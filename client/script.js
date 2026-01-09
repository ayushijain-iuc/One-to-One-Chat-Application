let ws = null;
let currentUser = null;
let authToken = null;
let currentReceiverId = null;
let currentReceiverUsername = null;
const API_BASE = '';

// Check if user is already logged in
document.addEventListener('DOMContentLoaded', () => {
    authToken = localStorage.getItem('authToken');
    const userData = localStorage.getItem('userData');
    
    if (authToken && userData) {
        currentUser = JSON.parse(userData);
        showChatContainer();
        connectToWebSocket();
    } else {
        showAuthModal();
    }
    
    // Initialize event listeners
    initializeEventListeners();
});

function initializeEventListeners() {
    // Auth tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tab = e.target.dataset.tab;
            switchTab(tab);
        });
    });
    
    // Login form
    document.getElementById('loginForm').addEventListener('submit', handleLogin);
    
    // Register form
    document.getElementById('registerForm').addEventListener('submit', handleRegister);
    
    // Chat controls
    document.getElementById('logoutBtn').addEventListener('click', handleLogout);
    document.getElementById('newChatBtn').addEventListener('click', showNewChatSection);
    document.getElementById('cancelChatBtn').addEventListener('click', hideNewChatSection);
    document.getElementById('sendBtn').addEventListener('click', sendMessage);
    
    const messageInput = document.getElementById('messageInput');
    messageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            sendMessage();
        }
    });
}

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.tab === tab) {
            btn.classList.add('active');
        }
    });
    
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
    });
    
    document.getElementById(`${tab}Tab`).classList.add('active');
    document.getElementById(`${tab}Error`).textContent = '';
}

async function handleLogin(e) {
    e.preventDefault();
    const errorDiv = document.getElementById('loginError');
    errorDiv.textContent = '';
    
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    
    try {
        const response = await fetch(`${API_BASE}/api/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            errorDiv.textContent = data.detail || 'Login failed';
            return;
        }
        
        // Store token and user data
        authToken = data.access_token;
        currentUser = data.user;
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('userData', JSON.stringify(currentUser));
        
        // Show chat interface
        showChatContainer();
        connectToWebSocket();
        
    } catch (error) {
        errorDiv.textContent = 'Connection error. Please try again.';
        console.error('Login error:', error);
    }
}

async function handleRegister(e) {
    e.preventDefault();
    const errorDiv = document.getElementById('registerError');
    errorDiv.textContent = '';
    
    const username = document.getElementById('regUsername').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;
    
    try {
        const response = await fetch(`${API_BASE}/api/register`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ username, email, password })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            errorDiv.textContent = data.detail || 'Registration failed';
            return;
        }
        
        // Store token and user data
        authToken = data.access_token;
        currentUser = data.user;
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('userData', JSON.stringify(currentUser));
        
        // Show chat interface
        showChatContainer();
        connectToWebSocket();
        
    } catch (error) {
        errorDiv.textContent = 'Connection error. Please try again.';
        console.error('Registration error:', error);
    }
}

function handleLogout() {
    if (ws) {
        ws.close();
    }
    localStorage.removeItem('authToken');
    localStorage.removeItem('userData');
    authToken = null;
    currentUser = null;
    currentReceiverId = null;
    showAuthModal();
    clearChatUI();
}

function showAuthModal() {
    document.getElementById('authModal').style.display = 'flex';
    document.getElementById('chatContainer').style.display = 'none';
}

function showChatContainer() {
    document.getElementById('authModal').style.display = 'none';
    document.getElementById('chatContainer').style.display = 'flex';
    document.getElementById('loggedInUsername').textContent = currentUser.username;
}

function connectToWebSocket() {
    // Close existing connection if any
    if (ws && ws.readyState !== WebSocket.CLOSED) {
        ws.close();
    }
    
    if (!currentUser || !currentUser.id) {
        alert('Please login first');
        return;
    }
    
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // For simplicity, use user_id in query instead of token for WebSocket auth
    const wsUrl = `${protocol}//${window.location.host}/ws/chat?user_id=${encodeURIComponent(currentUser.id)}`;
    
    console.log('Attempting WebSocket connection to:', wsUrl);
    
    try {
        ws = new WebSocket(wsUrl);
        
        ws.onopen = () => {
            console.log('✅ WebSocket connected successfully');
            updateConnectionStatus(true);
        };
        
        ws.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                console.log('📨 WebSocket message received:', data);
                handleWebSocketMessage(data);
            } catch (e) {
                console.error('Error parsing WebSocket message:', e, event.data);
            }
        };
        
        ws.onerror = (error) => {
            console.error('❌ WebSocket error:', error);
            updateConnectionStatus(false);
            // Try to get more error details
            if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
                console.error('WebSocket closed unexpectedly. Check server logs.');
            }
        };
        
        ws.onclose = (event) => {
            console.log('🔌 WebSocket disconnected. Code:', event.code, 'Reason:', event.reason);
            updateConnectionStatus(false);
            
            // If connection closed unexpectedly (not normal close), try to reconnect after 3 seconds
            if (event.code !== 1000 && authToken) {
                console.log('Attempting to reconnect in 3 seconds...');
                setTimeout(() => {
                    if (authToken) {
                        connectToWebSocket();
                    }
                }, 3000);
            }
        };
        
    } catch (error) {
        console.error('❌ Error creating WebSocket:', error);
        updateConnectionStatus(false);
        alert('Failed to connect to chat server. Please refresh the page and try again.');
    }
}

function handleWebSocketMessage(data) {
    console.log('Received message:', data);
    
    switch (data.type) {
        case 'connection':
            console.log('Connection confirmed:', data.message);
            break;
        
        case 'user_chats':
            displayUserChats(data.chats);
            break;
        
        case 'room_created':
            handleRoomCreated(data);
            break;
        
        case 'room_history':
            displayRoomHistory(data.room_id, data.messages);
            break;
        
        case 'new_message':
            handleNewMessage(data.message);
            break;
        
        case 'message_sent':
            // Confirmation that message was sent
            handleNewMessage(data.message);
            break;
        
        case 'error':
            alert('Error: ' + data.message);
            console.error('Server error:', data.message);
            break;
        
        default:
            console.log('Unknown message type:', data.type);
    }
}

function displayUserChats(chats) {
    const chatList = document.getElementById('chatList');
    chatList.innerHTML = '';
    
    if (chats.length === 0) {
        chatList.innerHTML = '<p class="empty-message">No active chats. Start a new chat!</p>';
        return;
    }
    
    chats.forEach(chat => {
        const chatItem = document.createElement('div');
        chatItem.className = 'chat-item';
        chatItem.dataset.receiverId = chat.partner_id;
        chatItem.dataset.receiverUsername = chat.partner_username;
        chatItem.dataset.roomId = chat.room_id;
        
        chatItem.innerHTML = `
            <div class="chat-item-name">${escapeHtml(chat.partner_username)}</div>
            <div class="chat-item-id">ID: ${chat.partner_id}</div>
        `;
        
        chatItem.addEventListener('click', () => {
            selectChatRoom(chat.partner_id, chat.partner_username, chat.room_id);
        });
        
        chatList.appendChild(chatItem);
    });
}

function handleRoomCreated(data) {
    currentReceiverId = data.receiver_id;
    currentReceiverUsername = data.receiver_username;
    
    // Update UI
    hideNewChatSection();
    selectChatRoom(data.receiver_id, data.receiver_username, data.room_id);
}

function selectChatRoom(receiverId, receiverUsername, roomId) {
    // Update active chat item
    document.querySelectorAll('.chat-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.receiverId == receiverId) {
            item.classList.add('active');
        }
    });
    
    currentReceiverId = receiverId;
    currentReceiverUsername = receiverUsername;
    
    // Update chat header
    document.getElementById('chatHeader').style.display = 'block';
    document.getElementById('currentPartner').textContent = receiverUsername;
    
    // Show message input
    document.getElementById('messageInputSection').style.display = 'flex';
    
    // Request chat history
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'get_history',
            receiver_id: receiverId
        }));
    }
}

function displayRoomHistory(roomId, messages) {
    const messagesContainer = document.getElementById('messagesContainer');
    messagesContainer.innerHTML = '';
    
    if (messages.length === 0) {
        messagesContainer.innerHTML = '<div class="welcome-message"><p>No messages yet. Start the conversation!</p></div>';
        return;
    }
    
    messages.forEach(msg => {
        displayMessage(msg);
    });
    
    // Scroll to bottom
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function handleNewMessage(message) {
    // Only display if this message is for the current chat
    if ((message.sender_id == currentReceiverId && message.receiver_id == currentUser.id) ||
        (message.receiver_id == currentReceiverId && message.sender_id == currentUser.id)) {
        displayMessage(message);
        const messagesContainer = document.getElementById('messagesContainer');
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    } else {
        // Update chat list if message is from another chat
        console.log('Message received for different chat');
        // Reload chats to show updated list
        if (ws && ws.readyState === WebSocket.OPEN) {
            // Chats will be refreshed on next connection or you can request them
        }
    }
}

function displayMessage(message) {
    const messagesContainer = document.getElementById('messagesContainer');
    
    // Remove welcome message if present
    const welcomeMsg = messagesContainer.querySelector('.welcome-message');
    if (welcomeMsg) {
        welcomeMsg.remove();
    }
    
    const isOwnMessage = message.sender_id === currentUser.id;
    
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${isOwnMessage ? 'own' : 'other'}`;
    
    const time = new Date(message.timestamp);
    const timeString = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    messageDiv.innerHTML = `
        ${!isOwnMessage ? `<div class="message-sender">${escapeHtml(getUsernameForId(message.sender_id) || 'User ' + message.sender_id)}</div>` : ''}
        <div class="message-bubble">
            <div class="message-text">${escapeHtml(message.message)}</div>
        </div>
        <div class="message-time">${timeString}</div>
    `;
    
    messagesContainer.appendChild(messageDiv);
}

function getUsernameForId(userId) {
    // Try to get username from chat items
    const chatItem = document.querySelector(`[data-receiver-id="${userId}"]`);
    if (chatItem) {
        return chatItem.dataset.receiverUsername;
    }
    return currentReceiverUsername;
}

async function showNewChatSection() {
    const newChatSection = document.getElementById('newChatSection');
    const usersList = document.getElementById('usersList');
    
    if (!authToken) {
        alert('Please login first');
        return;
    }
    
    newChatSection.style.display = 'block';
    usersList.innerHTML = '<p class="loading">Loading users...</p>';
    
    try {
        console.log('Fetching users list...');
        const response = await fetch(`${API_BASE}/api/users`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${authToken}`,
                'Content-Type': 'application/json'
            }
        });
        
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ detail: 'Unknown error' }));
            throw new Error(errorData.detail || 'Failed to fetch users');
        }
        
        const users = await response.json();
        console.log('Users fetched:', users);
        
        // Filter out current user
        const otherUsers = users.filter(user => user.id !== currentUser.id);
        
        if (otherUsers.length === 0) {
            usersList.innerHTML = '<p class="empty-message">No other users available. Ask someone to register!</p>';
            return;
        }
        
        usersList.innerHTML = '';
        otherUsers.forEach(user => {
            const userItem = document.createElement('div');
            userItem.className = 'user-item';
            userItem.innerHTML = `
                <div class="user-item-name">${escapeHtml(user.username)}</div>
                <div class="user-item-email">${escapeHtml(user.email)}</div>
            `;
            userItem.addEventListener('click', () => {
                console.log('Starting chat with user:', user.id, user.username);
                startChatWithUser(user.id, user.username);
            });
            usersList.appendChild(userItem);
        });
        
    } catch (error) {
        console.error('Error loading users:', error);
        usersList.innerHTML = `<p class="error-message">Failed to load users: ${error.message}. Please check your connection and try again.</p>`;
    }
}

function startChatWithUser(receiverId, receiverUsername) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
        alert('Please wait for connection');
        return;
    }
    
    if (receiverId === currentUser.id) {
        alert('You cannot chat with yourself');
        return;
    }
    
    ws.send(JSON.stringify({
        type: 'start_chat',
        receiver_id: receiverId
    }));
}

function sendMessage() {
    const messageInput = document.getElementById('messageInput');
    const message = messageInput.value.trim();
    
    if (!message || !currentReceiverId || !ws || ws.readyState !== WebSocket.OPEN) {
        return;
    }
    
    ws.send(JSON.stringify({
        type: 'send_message',
        receiver_id: currentReceiverId,
        message: message
    }));
    
    messageInput.value = '';
}

function hideNewChatSection() {
    document.getElementById('newChatSection').style.display = 'none';
}

function updateConnectionStatus(connected) {
    const status = document.getElementById('status');
    if (connected) {
        status.textContent = 'Connected';
        status.className = 'status connected';
    } else {
        status.textContent = 'Not Connected';
        status.className = 'status disconnected';
    }
}

function clearChatUI() {
    document.getElementById('chatList').innerHTML = '<p class="empty-message">No active chats. Start a new chat!</p>';
    document.getElementById('chatHeader').style.display = 'none';
    document.getElementById('messageInputSection').style.display = 'none';
    document.getElementById('messagesContainer').innerHTML = `
        <div class="welcome-message">
            <h2>Welcome to Secure Chat</h2>
            <p>Select a chat or start a new conversation!</p>
            <p class="security-note">🔒 Your conversations are private and isolated.</p>
        </div>
    `;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}