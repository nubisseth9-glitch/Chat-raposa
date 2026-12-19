const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let users = {}; // socketId -> {nick, age, gender, city, reports}
let banned = new Set();
let reports = {}; // nick -> count

io.on('connection', (socket) => {
  socket.on('join', (data) => {
    if (data.age < 16) {
      socket.emit('blocked', 'Você precisa ter 16 anos ou mais para usar o Chat Raposa.');
      return;
    }
    if (banned.has(data.nick.toLowerCase())) {
      socket.emit('blocked', 'Você foi banido.');
      return;
    }
    users[socket.id] = { ...data, reports: 0 };
    socket.emit('joined');
    io.emit('online', Object.keys(users).length);
  });

  socket.on('find', () => {
    const me = users[socket.id];
    if (!me) return;
    const others = Object.keys(users).filter(id => id !== socket.id && !users[id].partner);
    if (others.length === 0) {
      socket.emit('waiting');
      return;
    }
    const otherId = others[Math.floor(Math.random() * others.length)];
    users[socket.id].partner = otherId;
    users[otherId].partner = socket.id;
    io.to(socket.id).emit('matched', users[otherId]);
    io.to(otherId).emit('matched', users[socket.id]);
  });

  socket.on('message', (msg) => {
    const me = users[socket.id];
    if (!me || !me.partner) return;
    io.to(me.partner).emit('message', { from: me.nick, text: msg.text, type: msg.type });
  });

  socket.on('next', () => {
    const me = users[socket.id];
    if (me && me.partner) {
      const p = me.partner;
      io.to(p).emit('partner-left');
      if (users[p]) delete users[p].partner;
      delete me.partner;
    }
    socket.emit('search-again');
  });

  socket.on('report', () => {
    const me = users[socket.id];
    if (!me || !me.partner) return;
    const partner = users[me.partner];
    if (!partner) return;
    reports[partner.nick] = (reports[partner.nick] || 0) + 1;
    if (reports[partner.nick] >= 5) {
      banned.add(partner.nick.toLowerCase());
      io.to(me.partner).emit('blocked', 'Você foi banido por denúncias.');
    }
    io.to(me.partner).emit('reported');
    io.to(socket.id).emit('reported-ok');
  });

  socket.on('disconnect', () => {
    const me = users[socket.id];
    if (me && me.partner && users[me.partner]) {
      io.to(me.partner).emit('partner-left');
      delete users[me.partner].partner;
    }
    delete users[socket.id];
    io.emit('online', Object.keys(users).length);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log('Rodando na porta ' + PORT));
