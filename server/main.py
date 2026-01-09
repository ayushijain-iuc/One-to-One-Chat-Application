from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Depends, status
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from typing import Dict, Set, Optional
from datetime import datetime, timedelta
import json
import os
from pathlib import Path

from .database import init_db, get_db, User, Message
from .auth import (
    get_password_hash, 
    verify_password, 
    create_access_token, 
    get_user_from_token,
    verify_token,
    get_current_user
)
from .schemas import UserCreate, UserLogin, Token, UserResponse, MessageCreate, MessageResponse

app = FastAPI(title="One-to-One Chat Application")


BASE_DIR = Path(__file__).resolve().parent.parent
CLIENT_DIR = BASE_DIR / "client"


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup_event():
    try:
        init_db()
        print("Supabase database initialized successfully!")
    except Exception as e:
        print(f"Error initializing Supabase database: {e}")
        print("Please check your .env file and ensure SUPABASE_DB_URL is set correctly.")
        raise


active_connections: Dict[int, WebSocket] = {}
user_chat_rooms: Dict[int, Set[int]] = {}


def generate_room_id(user1_id: int, user2_id: int) -> str:
    return f"{min(user1_id, user2_id)}-{max(user1_id, user2_id)}"


async def send_message_to_user(receiver_id: int, message: dict, exclude_sender: Optional[int] = None):
    if receiver_id in active_connections and receiver_id != exclude_sender:
        try:
            await active_connections[receiver_id].send_json(message)
        except Exception as e:
            print(f"Error sending message to user {receiver_id}: {e}")


# ==================== AUTHENTICATION ENDPOINTS ====================

@app.post("/api/register", response_model=Token, status_code=status.HTTP_201_CREATED)
async def register(user_data: UserCreate, db: Session = Depends(get_db)):
    existing_user = db.query(User).filter(
        (User.username == user_data.username) | (User.email == user_data.email)
    ).first()
    
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username or email already registered"
        )
    
    # Create new user
    hashed_password = get_password_hash(user_data.password)
    db_user = User(
        username=user_data.username,
        email=user_data.email,
        password_hash=hashed_password
    )
    
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    
    # Create access token
    access_token = create_access_token(data={"sub": db_user.id})
    
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": UserResponse(
            id=db_user.id,
            username=db_user.username,
            email=db_user.email,
            created_at=db_user.created_at
        )
    }


@app.post("/api/login", response_model=Token)
async def login(login_data: UserLogin, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == login_data.username).first()
    if not user or not verify_password(login_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    # Create access token
    access_token = create_access_token(data={"sub": user.id})
    
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": UserResponse(
            id=user.id,
            username=user.username,
            email=user.email,
            created_at=user.created_at
        )
    }


@app.get("/api/users", response_model=list[UserResponse])
async def get_users(db: Session = Depends(get_db)):
    users = db.query(User).all()
    return users


# ==================== WEBSOCKET ENDPOINT ====================

@app.websocket("/ws/chat")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    db = next(get_db())

    try:
        query_params = websocket.query_params
        user_id_param = query_params.get("user_id") if query_params else None

        if not user_id_param:
            await websocket.send_json({
                "type": "error",
                "message": "user_id query parameter is required"
            })
            await websocket.close()
            return

        try:
            user_id = int(user_id_param)
        except ValueError:
            await websocket.send_json({
                "type": "error",
                "message": "Invalid user_id"
            })
            await websocket.close()
            return

        # Load user from database
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            await websocket.send_json({
                "type": "error",
                "message": "User not found for this user_id"
            })
            await websocket.close()
            return
    
        # Check if user is already connected
        if user_id in active_connections:
            await websocket.send_json({
                "type": "error",
                "message": "User already connected from another session"
            })
            await websocket.close()
            return

        active_connections[user_id] = websocket

        await websocket.send_json({
            "type": "connection",
            "message": f"Connected as {user.username}",
            "user_id": user_id,
            "username": user.username
        })
        
        sent_messages = db.query(Message).filter(Message.sender_id == user_id).all()
        received_messages = db.query(Message).filter(Message.receiver_id == user_id).all()
        
        chat_partners = set()
        for msg in sent_messages:
            chat_partners.add((msg.receiver_id, generate_room_id(user_id, msg.receiver_id)))
        for msg in received_messages:
            chat_partners.add((msg.sender_id, generate_room_id(user_id, msg.sender_id)))
        
        chat_list = []
        for partner_id, room_id in chat_partners:
            partner = db.query(User).filter(User.id == partner_id).first()
            if partner:
                chat_list.append({
                    "room_id": room_id,
                    "partner_id": partner_id,
                    "partner_username": partner.username
                })
        
        await websocket.send_json({
            "type": "user_chats",
            "chats": chat_list
        })
        
        while True:
            data = await websocket.receive_json()
            message_type = data.get("type")

            if message_type == "start_chat":
                receiver_id = data.get("receiver_id")
                
                if not receiver_id:
                    await websocket.send_json({
                        "type": "error",
                        "message": "receiver_id is required"
                    })
                    continue
                
                if receiver_id == user_id:
                    await websocket.send_json({
                        "type": "error",
                        "message": "You cannot chat with yourself"
                    })
                    continue
                
                # Verify receiver exists
                receiver = db.query(User).filter(User.id == receiver_id).first()
                if not receiver:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Receiver user not found"
                    })
                    continue
                
                room_id = generate_room_id(user_id, receiver_id)
                
                if user_id not in user_chat_rooms:
                    user_chat_rooms[user_id] = set()
                user_chat_rooms[user_id].add(receiver_id)
                
                await websocket.send_json({
                    "type": "room_created",
                    "room_id": room_id,
                    "receiver_id": receiver_id,
                    "receiver_username": receiver.username
                })
                

                messages = db.query(Message).filter(
                    ((Message.sender_id == user_id) & (Message.receiver_id == receiver_id)) |
                    ((Message.sender_id == receiver_id) & (Message.receiver_id == user_id))
                ).order_by(Message.timestamp.asc()).all()
                
                message_list = []
                for msg in messages:
                    message_list.append({
                        "id": msg.id,
                        "sender_id": msg.sender_id,
                        "receiver_id": msg.receiver_id,
                        "message": msg.message,
                        "timestamp": msg.timestamp.isoformat()
                    })
                
                await websocket.send_json({
                    "type": "room_history",
                    "room_id": room_id,
                    "messages": message_list
                })
            
            elif message_type == "send_message":
                receiver_id = data.get("receiver_id")
                message_text = data.get("message")
                
                if not receiver_id or not message_text:
                    await websocket.send_json({
                        "type": "error",
                        "message": "receiver_id and message are required"
                    })
                    continue
                
                if receiver_id == user_id:
                    await websocket.send_json({
                        "type": "error",
                        "message": "You cannot send messages to yourself"
                    })
                    continue
                
                # Verify receiver exists
                receiver = db.query(User).filter(User.id == receiver_id).first()
                if not receiver:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Receiver user not found"
                    })
                    continue
                

                db_message = Message(
                    sender_id=user_id,
                    receiver_id=receiver_id,
                    message=message_text
                )
                db.add(db_message)
                db.commit()
                db.refresh(db_message)
                

                message_obj = {
                    "id": db_message.id,
                    "sender_id": db_message.sender_id,
                    "receiver_id": db_message.receiver_id,
                    "message": db_message.message,
                    "timestamp": db_message.timestamp.isoformat()
                }
                

                await send_message_to_user(receiver_id, {
                    "type": "new_message",
                    "message": message_obj
                }, exclude_sender=user_id)
                

                await websocket.send_json({
                    "type": "message_sent",
                    "message": message_obj
                })
            
            elif message_type == "get_history":
                receiver_id = data.get("receiver_id")
                
                if not receiver_id:
                    await websocket.send_json({
                        "type": "error",
                        "message": "receiver_id is required"
                    })
                    continue
                
                if receiver_id == user_id:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Invalid receiver_id"
                    })
                    continue
                
                messages = db.query(Message).filter(
                    ((Message.sender_id == user_id) & (Message.receiver_id == receiver_id)) |
                    ((Message.sender_id == receiver_id) & (Message.receiver_id == user_id))
                ).order_by(Message.timestamp.asc()).all()
                
                message_list = []
                for msg in messages:
                    message_list.append({
                        "id": msg.id,
                        "sender_id": msg.sender_id,
                        "receiver_id": msg.receiver_id,
                        "message": msg.message,
                        "timestamp": msg.timestamp.isoformat()
                    })
                
                room_id = generate_room_id(user_id, receiver_id)
                await websocket.send_json({
                    "type": "room_history",
                    "room_id": room_id,
                    "messages": message_list
                })
            
            else:
                await websocket.send_json({
                    "type": "error",
                    "message": f"Unknown message type: {message_type}"
                })
    
    except WebSocketDisconnect:
        print(f"User {user_id} ({user.username}) disconnected")
    except Exception as e:
        print(f"Error in websocket connection for user {user_id}: {e}")
        import traceback
        traceback.print_exc()
    finally:
        if user_id in active_connections:
            del active_connections[user_id]
        if user_id in user_chat_rooms:
            del user_chat_rooms[user_id]
        db.close()


# ==================== REST API ENDPOINTS ====================


app.mount("/static", StaticFiles(directory=str(CLIENT_DIR)), name="static")


@app.get("/")
async def get_chat_page():
    index_path = CLIENT_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(
            status_code=500,
            detail=f"HTML file not found at {index_path}. Please check your project structure."
        )
    
    with open(index_path, "r", encoding="utf-8") as f:
        return HTMLResponse(content=f.read())


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "active_connections": len(active_connections),
        "message": "Server is running"
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)