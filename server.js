const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const englishWords = require('an-array-of-english-words');
const { ANSWERS_5, ANSWERS_6, ANSWERS_7 } = require('./answers.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Build valid-word sets per length, used for guess validation
const allValid = new Set(englishWords);
const validByLen = { 5: new Set(), 6: new Set(), 7: new Set() };
for (const w of englishWords) {
  if (validByLen[w.length]) validByLen[w.length].add(w);
}

// Clean answer lists: dedupe, lowercase, only keep words that are real English
function cleanAnswers(arr, len) {
  return [...new Set(arr.map(w => w.toLowerCase()))]
    .filter(w => w.length === len && allValid.has(w));
}
const answers = {
  5: cleanAnswers(ANSWERS_5, 5),
  6: cleanAnswers(ANSWERS_6, 6),
  7: cleanAnswers(ANSWERS_7, 7),
};
console.log(`Answer pools: 5=${answers[5].length}, 6=${answers[6].length}, 7=${answers[7].length}`);

// Settings constraints
const MIN_ATTEMPTS = 4;
const MAX_ATTEMPTS = 10;
const VALID_LENGTHS = [5, 6, 7];

// Rooms: roomCode -> room data
const rooms = {};

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return rooms[code] ? generateRoomCode() : code;
}

function pickWord(length) {
  const pool = answers[length] || answers[5];
  return pool[Math.floor(Math.random() * pool.length)];
}

function evaluateGuess(guess, word) {
  guess = guess.toLowerCase();
  word = word.toLowerCase();
  const len = word.length;
  const result = Array(len).fill('absent');
  const wordArr = word.split('');
  const guessArr = guess.split('');
  for (let i = 0; i < len; i++) {
    if (guessArr[i] === wordArr[i]) {
      result[i] = 'correct';
      wordArr[i] = null;
      guessArr[i] = null;
    }
  }
  for (let i = 0; i < len; i++) {
    if (guessArr[i] === null) continue;
    const idx = wordArr.indexOf(guessArr[i]);
    if (idx !== -1) {
      result[i] = 'present';
      wordArr[idx] = null;
    }
  }
  return result;
}

function isValidGuess(guess, length) {
  if (typeof guess !== 'string') return false;
  if (guess.length !== length) return false;
  if (!/^[a-zA-Z]+$/.test(guess)) return false;
  return validByLen[length] && validByLen[length].has(guess.toLowerCase());
}

function sanitizeSettings(settings) {
  let length = parseInt(settings?.length, 10);
  let attempts = parseInt(settings?.attempts, 10);
  if (!VALID_LENGTHS.includes(length)) length = 5;
  if (isNaN(attempts) || attempts < MIN_ATTEMPTS || attempts > MAX_ATTEMPTS) attempts = 6;
  return { length, attempts };
}

function publicRoomState(room) {
  return {
    code: room.code,
    mode: room.mode, // 'solo' or 'duel'
    settings: room.settings,
    players: room.players.map(p => ({
      id: p.id,
      username: p.username,
      guesses: p.guesses,
      finished: p.finished,
      won: p.won,
      attempts: p.guesses.length
    })),
    started: room.started,
    finished: room.finished || false,
    word: room.finished ? room.word : null,
    winner: room.winner || null
  };
}

function broadcastState(roomCode) {
  const room = rooms[roomCode];
  if (!room) return;
  io.to(roomCode).emit('roomState', publicRoomState(room));
}

function endRound(roomCode, reason) {
  const room = rooms[roomCode];
  if (!room || room.finished) return;
  room.finished = true;

  const winners = room.players.filter(p => p.won);
  if (room.mode === 'solo') {
    room.winner = winners.length ? winners[0].username : null;
  } else if (winners.length === 1) {
    room.winner = winners[0].username;
  } else if (winners.length > 1) {
    winners.sort((a, b) => a.guesses.length - b.guesses.length);
    if (winners[0].guesses.length === winners[1].guesses.length) {
      room.winner = 'draw';
    } else {
      room.winner = winners[0].username;
    }
  } else {
    room.winner = null;
  }
  io.to(roomCode).emit('roundEnd', {
    word: room.word,
    winner: room.winner,
    reason
  });
  broadcastState(roomCode);
}

function startRound(roomCode) {
  const room = rooms[roomCode];
  if (!room) return;
  if (room.mode === 'duel' && room.players.length !== 2) return;
  room.word = pickWord(room.settings.length);
  room.started = true;
  room.finished = false;
  room.winner = null;
  room.players.forEach(p => {
    p.guesses = [];
    p.finished = false;
    p.won = false;
  });
  io.to(roomCode).emit('roundStart', {
    settings: room.settings,
    mode: room.mode
  });
  broadcastState(roomCode);
}

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('createSolo', ({ username, settings }, callback) => {
    if (!username || !username.trim()) return callback({ error: 'Username required' });
    const cleanSettings = sanitizeSettings(settings);
    const code = generateRoomCode();
    rooms[code] = {
      code,
      mode: 'solo',
      settings: cleanSettings,
      players: [{
        id: socket.id,
        username: username.trim().slice(0, 16),
        guesses: [],
        finished: false,
        won: false
      }],
      word: null,
      started: false,
      finished: false
    };
    socket.join(code);
    socket.data.room = code;
    socket.data.username = username.trim().slice(0, 16);
    callback({ success: true, roomCode: code });
    setTimeout(() => startRound(code), 200);
  });

  socket.on('createRoom', ({ username, settings }, callback) => {
    if (!username || !username.trim()) return callback({ error: 'Username required' });
    const cleanSettings = sanitizeSettings(settings);
    const code = generateRoomCode();
    rooms[code] = {
      code,
      mode: 'duel',
      settings: cleanSettings,
      players: [{
        id: socket.id,
        username: username.trim().slice(0, 16),
        guesses: [],
        finished: false,
        won: false
      }],
      word: null,
      started: false,
      finished: false
    };
    socket.join(code);
    socket.data.room = code;
    socket.data.username = username.trim().slice(0, 16);
    callback({ success: true, roomCode: code, settings: cleanSettings });
    broadcastState(code);
  });

  socket.on('joinRoom', ({ username, roomCode }, callback) => {
    if (!username || !username.trim()) return callback({ error: 'Username required' });
    if (!roomCode) return callback({ error: 'Room code required' });
    const code = roomCode.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return callback({ error: 'Room not found' });
    if (room.mode !== 'duel') return callback({ error: 'This room is not a multiplayer room' });
    if (room.players.length >= 2) return callback({ error: 'Room is full' });

    room.players.push({
      id: socket.id,
      username: username.trim().slice(0, 16),
      guesses: [],
      finished: false,
      won: false
    });
    socket.join(code);
    socket.data.room = code;
    socket.data.username = username.trim().slice(0, 16);
    callback({ success: true, roomCode: code, settings: room.settings });
    broadcastState(code);
    if (room.players.length === 2) {
      setTimeout(() => startRound(code), 1500);
    }
  });

  socket.on('guess', ({ guess }) => {
    const code = socket.data.room;
    if (!code) return;
    const room = rooms[code];
    if (!room || !room.started || room.finished) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.finished) return;

    const wordLen = room.settings.length;
    if (!isValidGuess(guess, wordLen)) {
      socket.emit('invalidGuess', 'Not in word list');
      return;
    }

    const evaluation = evaluateGuess(guess, room.word);
    player.guesses.push({ word: guess.toLowerCase(), result: evaluation });
    if (evaluation.every(r => r === 'correct')) {
      player.won = true;
      player.finished = true;
    } else if (player.guesses.length >= room.settings.attempts) {
      player.finished = true;
    }
    broadcastState(code);

    const allFinished = room.players.every(p => p.finished);
    if (allFinished) endRound(code, 'allFinished');
  });

  socket.on('rematch', (newSettings) => {
    const code = socket.data.room;
    if (!code) return;
    const room = rooms[code];
    if (!room || !room.finished) return;
    if (!room.players.find(p => p.id === socket.id)) return;
    if (newSettings) {
      room.settings = sanitizeSettings(newSettings);
    }
    startRound(code);
  });

  socket.on('leaveRoom', () => handleLeave(socket));
  socket.on('disconnect', () => {
    console.log('Disconnected:', socket.id);
    handleLeave(socket);
  });

  function handleLeave(sock) {
    const code = sock.data.room;
    if (!code) return;
    const room = rooms[code];
    if (!room) return;
    room.players = room.players.filter(p => p.id !== sock.id);
    sock.leave(code);
    sock.data.room = null;
    if (room.players.length === 0) {
      delete rooms[code];
    } else if (room.mode === 'duel') {
      room.started = false;
      room.finished = true;
      io.to(code).emit('opponentLeft');
      broadcastState(code);
    }
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
