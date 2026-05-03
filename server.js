const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// 5-letter word list
const WORDS = [
  'apple', 'beach', 'crane', 'dance', 'eagle', 'flame', 'grape', 'house',
  'image', 'juice', 'knife', 'lemon', 'mango', 'noble', 'ocean', 'piano',
  'queen', 'river', 'snake', 'tiger', 'unity', 'voice', 'water', 'youth',
  'zebra', 'brave', 'cloud', 'drink', 'earth', 'flute', 'globe', 'heart',
  'ivory', 'jolly', 'koala', 'light', 'music', 'night', 'olive', 'pearl',
  'quiet', 'royal', 'shine', 'tooth', 'urban', 'vivid', 'whale', 'xenon',
  'yacht', 'angel', 'bread', 'chair', 'dream', 'enjoy', 'fairy', 'green',
  'happy', 'input', 'joker', 'krypt', 'large', 'magic', 'novel', 'opera',
  'plant', 'quick', 'radio', 'sword', 'truth', 'under', 'vague', 'world',
  'craft', 'depth', 'frost', 'glory', 'haste', 'irate', 'jelly', 'lucky',
  'merry', 'nerve', 'paint', 'quest', 'reach', 'storm', 'thumb', 'vivid',
  'witty', 'youth', 'beast', 'charm', 'dwell', 'empty', 'flick', 'guide',
  'hover', 'irony', 'joint', 'knock', 'lobby', 'mount', 'nymph', 'orbit'
];

const ROUND_TIME = 90; // seconds per turn-cycle (countdown)
const MAX_ATTEMPTS = 6;

// rooms: roomCode -> { players: [{id, username, guesses, finished, won}], word, started, timer, timeLeft }
const rooms = {};

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return rooms[code] ? generateRoomCode() : code;
}

function pickWord() {
  return WORDS[Math.floor(Math.random() * WORDS.length)].toLowerCase();
}

function evaluateGuess(guess, word) {
  // returns array of 'correct' | 'present' | 'absent' for each letter
  guess = guess.toLowerCase();
  word = word.toLowerCase();
  const result = Array(5).fill('absent');
  const wordArr = word.split('');
  const guessArr = guess.split('');

  // First pass: greens
  for (let i = 0; i < 5; i++) {
    if (guessArr[i] === wordArr[i]) {
      result[i] = 'correct';
      wordArr[i] = null;
      guessArr[i] = null;
    }
  }
  // Second pass: yellows
  for (let i = 0; i < 5; i++) {
    if (guessArr[i] === null) continue;
    const idx = wordArr.indexOf(guessArr[i]);
    if (idx !== -1) {
      result[i] = 'present';
      wordArr[idx] = null;
    }
  }
  return result;
}

function publicRoomState(room) {
  return {
    players: room.players.map(p => ({
      id: p.id,
      username: p.username,
      // Public view: send guesses with feedback only (not the raw letters of opponent are still visible — that's standard Wordle behavior, opponent sees your letters)
      guesses: p.guesses,
      finished: p.finished,
      won: p.won,
      attempts: p.guesses.length
    })),
    started: room.started,
    timeLeft: room.timeLeft,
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
  if (room.timer) {
    clearInterval(room.timer);
    room.timer = null;
  }
  // Determine winner
  const winners = room.players.filter(p => p.won);
  if (winners.length === 1) {
    room.winner = winners[0].username;
  } else if (winners.length > 1) {
    // both got it — whoever got it in fewer guesses wins; ties = draw
    winners.sort((a, b) => a.guesses.length - b.guesses.length);
    if (winners[0].guesses.length === winners[1].guesses.length) {
      room.winner = 'draw';
    } else {
      room.winner = winners[0].username;
    }
  } else {
    room.winner = null; // nobody won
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
  if (!room || room.players.length !== 2) return;
  room.word = pickWord();
  room.started = true;
  room.finished = false;
  room.winner = null;
  room.timeLeft = ROUND_TIME;
  room.players.forEach(p => {
    p.guesses = [];
    p.finished = false;
    p.won = false;
  });
  io.to(roomCode).emit('roundStart', { timeLeft: room.timeLeft });
  broadcastState(roomCode);

  if (room.timer) clearInterval(room.timer);
  room.timer = setInterval(() => {
    if (!rooms[roomCode]) {
      clearInterval(room.timer);
      return;
    }
    room.timeLeft -= 1;
    io.to(roomCode).emit('timer', room.timeLeft);
    if (room.timeLeft <= 0) {
      endRound(roomCode, 'timeout');
    }
  }, 1000);
}

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('createRoom', ({ username }, callback) => {
    if (!username || !username.trim()) {
      return callback({ error: 'Username required' });
    }
    const code = generateRoomCode();
    rooms[code] = {
      code,
      players: [{
        id: socket.id,
        username: username.trim().slice(0, 16),
        guesses: [],
        finished: false,
        won: false
      }],
      word: null,
      started: false,
      finished: false,
      timer: null,
      timeLeft: ROUND_TIME
    };
    socket.join(code);
    socket.data.room = code;
    socket.data.username = username.trim().slice(0, 16);
    callback({ success: true, roomCode: code });
    broadcastState(code);
  });

  socket.on('joinRoom', ({ username, roomCode }, callback) => {
    if (!username || !username.trim()) {
      return callback({ error: 'Username required' });
    }
    if (!roomCode) return callback({ error: 'Room code required' });
    const code = roomCode.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return callback({ error: 'Room not found' });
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
    callback({ success: true, roomCode: code });
    broadcastState(code);

    // auto-start when 2 players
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
    if (typeof guess !== 'string' || guess.length !== 5 || !/^[a-zA-Z]+$/.test(guess)) {
      socket.emit('errorMsg', 'Invalid guess');
      return;
    }
    const evaluation = evaluateGuess(guess, room.word);
    player.guesses.push({ word: guess.toLowerCase(), result: evaluation });
    if (evaluation.every(r => r === 'correct')) {
      player.won = true;
      player.finished = true;
    } else if (player.guesses.length >= MAX_ATTEMPTS) {
      player.finished = true;
    }
    broadcastState(code);

    // round ends when both players finished, OR someone wins immediately
    const allFinished = room.players.every(p => p.finished);
    if (allFinished) {
      endRound(code, 'allFinished');
    }
  });

  socket.on('rematch', () => {
    const code = socket.data.room;
    if (!code) return;
    const room = rooms[code];
    if (!room) return;
    if (!room.players.find(p => p.id === socket.id)) return;
    if (!room.finished) return;
    if (room.players.length !== 2) return;
    // simple: any player can trigger rematch — could require both, but keeping simple for usability
    startRound(code);
  });

  socket.on('leaveRoom', () => {
    handleLeave(socket);
  });

  socket.on('disconnect', () => {
    console.log('Disconnected:', socket.id);
    handleLeave(socket);
  });

  function handleLeave(socket) {
    const code = socket.data.room;
    if (!code) return;
    const room = rooms[code];
    if (!room) return;
    room.players = room.players.filter(p => p.id !== socket.id);
    socket.leave(code);
    socket.data.room = null;

    if (room.players.length === 0) {
      if (room.timer) clearInterval(room.timer);
      delete rooms[code];
    } else {
      // notify remaining player
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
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
