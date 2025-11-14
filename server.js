const express = require('express'); 
const http = require('http');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(__dirname + '/index.html');
});

io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);

  // ----------------------
  // Handle joining a room
  // ----------------------
  socket.on('join room', (roomName) => {
    socket.join(roomName);
    socket.room = roomName; 
    console.log(`User ${socket.id} joined room: ${roomName}`);

    // Notify existing users about new user
    socket.to(roomName).emit('user-joined', socket.id);

    // Notify new user about existing users
    const clients = Array.from(io.sockets.adapter.rooms.get(roomName) || []);
    clients.forEach(clientId => {
      if (clientId !== socket.id) {
        socket.emit('user-joined', clientId);
      }
    });

    console.log(`Clients in room ${roomName}: ${clients.length}`);
  });

  // ----------------------
  // Chat messages
  // ----------------------
  socket.on('chat message', (msg) => {
    if (socket.room) {
      io.to(socket.room).emit('chat message', msg);
    }
  });

  // ----------------------
  // WebRTC signaling
  // ----------------------
  socket.on('signal', (data) => {
    if (socket.room && data.target) {
      // Send signal specifically to the target peer
      io.to(data.target).emit('signal', { ...data, sender: socket.id });
    }
  });

  // ----------------------
  // Handle disconnect
  // ----------------------
  socket.on('disconnect', () => {
    console.log(`User disconnected: ${socket.id}`);
    if (socket.room) {
      socket.to(socket.room).emit('user-left', socket.id);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
