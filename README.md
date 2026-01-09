One-to-One Chat Application (FastAPI)

    A secure, real-time one-to-one chat app built with **FastAPI**, **WebSockets**, **JWT**, and **Supabase (PostgreSQL)**.  
Each conversation is private: users can see only their own chats.

Overview

- Register and log in users
- Start one-to-one private chats
- Exchange messages in real time via WebSockets
- Messages are stored in Supabase and loaded when a chat opens

Key Features

- User registration and login
- Secure password hashing (bcrypt)
- JWT-based authentication
- Real-time one-to-one messaging (no group chat)
- Per-conversation message history
- Strong isolation: users see only their own conversations
- Clean, modern UI

Tech Stack

- **Backend**: FastAPI, SQLAlchemy
- **Real-time**: WebSockets
- **Auth**: JWT
- **Database**: Supabase (PostgreSQL)
- **Frontend**: HTML, CSS, JavaScript

How It Works

1. User registers or logs in
2. Server returns a JWT token
3. Frontend opens a WebSocket connection
4. User selects another user to start a private chat
5. Messages are exchanged in real time and stored in Supabase

Security

- Passwords are never stored in plain text (bcrypt hashing)
- JWT tokens protect authenticated APIs
- Users can only access messages they sent or received

Setup & Run

1. Install dependencies:
   - `pip install -r requirements.txt`
2. Configure Supabase:
   - Create a `.env` file with your `SUPABASE_DB_URL`
3. Run the server:
   - `python run_server.py`
4. Open `http://localhost:8000` in your browser

Future Improvements

- End-to-end message encryption
- File sharing
- Typing indicators
- Read receipts
- Email verification and password reset