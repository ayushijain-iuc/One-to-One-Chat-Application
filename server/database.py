from sqlalchemy import create_engine, Column, Integer, String, DateTime, ForeignKey, Text
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker, relationship
from datetime import datetime
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Supabase database connection URL from environment variables
# Format: postgresql://postgres:[password]@[host]:[port]/postgres
SUPABASE_DB_URL = os.getenv("SUPABASE_DB_URL") or os.getenv("DATABASE_URL")

if not SUPABASE_DB_URL:
    raise ValueError(
        "SUPABASE_DB_URL or DATABASE_URL must be set in .env file. "
        "Format: postgresql://postgres:[password]@[host]:[port]/postgres"
    )

# Create SQLAlchemy engine for Supabase PostgreSQL
engine = create_engine(
    SUPABASE_DB_URL,
    pool_pre_ping=True,  # Verify connections before using them
    pool_size=5,
    max_overflow=10
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


class User(Base):
    __tablename__ = "chat_users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    sent_messages = relationship("Message", foreign_keys="Message.sender_id", back_populates="sender")
    received_messages = relationship("Message", foreign_keys="Message.receiver_id", back_populates="receiver")


class Message(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    sender_id = Column(Integer, ForeignKey("chat_users.id"), nullable=False)
    receiver_id = Column(Integer, ForeignKey("chat_users.id"), nullable=False)
    message = Column(Text, nullable=False)
    timestamp = Column(DateTime, default=datetime.utcnow, nullable=False)

    # Relationships
    sender = relationship("User", foreign_keys=[sender_id], back_populates="sent_messages")
    receiver = relationship("User", foreign_keys=[receiver_id], back_populates="received_messages")



def init_db():
    try:
        Base.metadata.create_all(bind=engine)
        print("Database tables created/verified in Supabase successfully!")
    except Exception as e:
        print(f"Error creating database tables: {e}")
        raise



def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()