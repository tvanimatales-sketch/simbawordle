// ===== State =====
const socket = io();
let myId = null;
let currentRoom = null;
let myUsername = '';
let currentGuess = '';
let myAttempts = 0;        // server-confirmed attempts
let canType = false;
let gameFinished = false;
const MAX_ATTEMPTS = 6;

// ===== DOM =====
const screens = {
  lobby: document.getElementById('lobby'),
  waiting: document.getElementById('waiting'),
  game: document.getElementById('game')
};
const $ = id => document.getElementById(id);

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

function toast(msg) {
  const bar = $('messageBar');
  bar.textContent = msg;
  bar.classList.add('toast');
  setTimeout(() => {
    bar.classList.remove('toast');
    bar.textContent = '';
  }, 2000);
}

// ===== Lobby =====
$('createBtn').addEventListener('click', () => {
  const username = $('username').value.trim();
  if (!username) {
    $('lobbyError').textContent = 'Please enter a username';
    return;
  }
  myUsername = username;
  socket.emit('createRoom', { username }, (res) => {
    if (res.error) {
      $('lobbyError').textContent = res.error;
    } else {
      currentRoom = res.roomCode;
      $('roomCodeDisplay').textContent = res.roomCode;
      showScreen('waiting');
    }
  });
});

$('joinBtn').addEventListener('click', () => {
  const username = $('username').value.trim();
  const roomCode = $('roomCode').value.trim().toUpperCase();
  if (!username) {
    $('lobbyError').textContent = 'Please enter a username';
    return;
  }
  if (!roomCode) {
    $('lobbyError').textContent = 'Please enter a room code';
    return;
  }
  myUsername = username;
  socket.emit('joinRoom', { username, roomCode }, (res) => {
    if (res.error) {
      $('lobbyError').textContent = res.error;
    } else {
      currentRoom = res.roomCode;
    }
  });
});

$('roomCode').addEventListener('input', e => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

$('roomCode').addEventListener('keypress', e => {
  if (e.key === 'Enter') $('joinBtn').click();
});

$('username').addEventListener('keypress', e => {
  if (e.key === 'Enter') $('createBtn').click();
});

$('copyCodeBtn').addEventListener('click', () => {
  if (!currentRoom) return;
  navigator.clipboard.writeText(currentRoom).then(() => {
    $('copyCodeBtn').textContent = 'Copied!';
    setTimeout(() => $('copyCodeBtn').textContent = 'Copy Code', 1500);
  }).catch(() => {});
});

$('leaveWaitingBtn').addEventListener('click', leaveRoom);
$('leaveBtn').addEventListener('click', leaveRoom);

function leaveRoom() {
  socket.emit('leaveRoom');
  currentRoom = null;
  resetGame();
  showScreen('lobby');
}

// ===== Rules modal =====
$('rulesBtn').addEventListener('click', () => $('rulesModal').classList.add('active'));
$('closeRulesBtn').addEventListener('click', () => $('rulesModal').classList.remove('active'));

// ===== Build boards =====
function buildBoard(boardEl) {
  boardEl.innerHTML = '';
  for (let r = 0; r < MAX_ATTEMPTS; r++) {
    const row = document.createElement('div');
    row.className = 'board-row';
    for (let c = 0; c < 5; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.row = r;
      tile.dataset.col = c;
      row.appendChild(tile);
    }
    boardEl.appendChild(row);
  }
}

// ===== Build keyboard =====
const KEYBOARD_LAYOUT = [
  ['Q','W','E','R','T','Y','U','I','O','P'],
  ['A','S','D','F','G','H','J','K','L'],
  ['ENTER','Z','X','C','V','B','N','M','BACK']
];

function buildKeyboard() {
  const kb = $('keyboard');
  kb.innerHTML = '';
  KEYBOARD_LAYOUT.forEach(row => {
    const rowEl = document.createElement('div');
    rowEl.className = 'keyboard-row';
    row.forEach(key => {
      const btn = document.createElement('button');
      btn.className = 'key';
      btn.dataset.key = key;
      if (key === 'ENTER' || key === 'BACK') btn.classList.add('wide');
      btn.textContent = key === 'BACK' ? '⌫' : key;
      btn.addEventListener('click', () => handleKeyPress(key));
      rowEl.appendChild(btn);
    });
    kb.appendChild(rowEl);
  });
}

buildKeyboard();

// ===== Input handling =====
function handleKeyPress(key) {
  if (!canType || gameFinished) return;

  if (key === 'ENTER') {
    if (currentGuess.length !== 5) {
      shakeCurrentRow();
      toast('Need 5 letters');
      return;
    }
    submitGuess();
  } else if (key === 'BACK') {
    if (currentGuess.length > 0) {
      currentGuess = currentGuess.slice(0, -1);
      renderCurrentGuess();
    }
  } else if (/^[A-Z]$/.test(key)) {
    if (currentGuess.length < 5) {
      currentGuess += key.toLowerCase();
      renderCurrentGuess();
    }
  }
}

document.addEventListener('keydown', e => {
  if (!screens.game.classList.contains('active')) return;
  if ($('rulesModal').classList.contains('active')) return;
  if ($('resultModal').classList.contains('active')) return;
  const k = e.key.toUpperCase();
  if (k === 'ENTER') { e.preventDefault(); handleKeyPress('ENTER'); }
  else if (k === 'BACKSPACE') { e.preventDefault(); handleKeyPress('BACK'); }
  else if (/^[A-Z]$/.test(k)) handleKeyPress(k);
});

function renderCurrentGuess() {
  const board = $('player1Board');
  const row = board.children[myAttempts];
  if (!row) return;
  for (let c = 0; c < 5; c++) {
    const tile = row.children[c];
    const ch = currentGuess[c];
    if (ch) {
      tile.textContent = ch.toUpperCase();
      tile.classList.add('filled');
    } else {
      tile.textContent = '';
      tile.classList.remove('filled');
    }
  }
}

function shakeCurrentRow() {
  const board = $('player1Board');
  const row = board.children[myAttempts];
  if (!row) return;
  Array.from(row.children).forEach(tile => {
    tile.classList.add('shake');
    setTimeout(() => tile.classList.remove('shake'), 400);
  });
}

function submitGuess() {
  socket.emit('guess', { guess: currentGuess });
  // we don't clear currentGuess yet — wait for server confirmation via roomState
}

// ===== Render player boards from server state =====
function renderPlayerBoard(boardEl, guesses, isOpponent, animate = false) {
  for (let r = 0; r < MAX_ATTEMPTS; r++) {
    const row = boardEl.children[r];
    const guess = guesses[r];
    for (let c = 0; c < 5; c++) {
      const tile = row.children[c];
      tile.classList.remove('filled', 'correct', 'present', 'absent', 'revealing');
      if (guess) {
        tile.textContent = isOpponent ? '' : guess.word[c].toUpperCase();
        tile.classList.add(guess.result[c]);
        if (animate && r === guesses.length - 1) {
          // animate the freshly-submitted row
          tile.style.animationDelay = `${c * 100}ms`;
          tile.classList.add('revealing');
        }
      } else {
        tile.textContent = '';
      }
    }
  }
}

function updateKeyboardColors(myGuesses) {
  // best-color rule: correct > present > absent
  const best = {};
  myGuesses.forEach(g => {
    g.word.split('').forEach((ch, i) => {
      const upper = ch.toUpperCase();
      const cur = best[upper];
      const newRes = g.result[i];
      const rank = { correct: 3, present: 2, absent: 1 };
      if (!cur || rank[newRes] > rank[cur]) {
        best[upper] = newRes;
      }
    });
  });
  document.querySelectorAll('.key').forEach(key => {
    key.classList.remove('correct', 'present', 'absent');
    const ch = key.dataset.key;
    if (best[ch]) key.classList.add(best[ch]);
  });
}

// ===== Server events =====
socket.on('connect', () => { myId = socket.id; });

socket.on('roomState', (state) => {
  if (!state) return;
  // Identify me and opponent
  const me = state.players.find(p => p.id === myId);
  const opp = state.players.find(p => p.id !== myId);

  if (state.players.length === 2 && state.started) {
    // make sure we're on the game screen
    if (!screens.game.classList.contains('active')) {
      $('gameRoomCode').textContent = currentRoom || '';
      buildBoard($('player1Board'));
      buildBoard($('player2Board'));
      showScreen('game');
    }
  }

  if (me) {
    $('player1Name').textContent = me.username + ' (you)';
    const prevAttempts = myAttempts;
    myAttempts = me.guesses.length;
    const newGuess = myAttempts > prevAttempts;
    renderPlayerBoard($('player1Board'), me.guesses, false, newGuess);
    updateKeyboardColors(me.guesses);

    if (newGuess) {
      currentGuess = '';
    }

    canType = state.started && !state.finished && !me.finished;

    let status = 'guessing...';
    if (me.won) status = '🏆 won!';
    else if (me.finished) status = 'out of guesses';
    else status = `${MAX_ATTEMPTS - me.guesses.length} left`;
    $('player1Status').textContent = status;
    $('player1Status').className = 'player-status' + (me.won ? ' won' : me.finished ? ' lost' : '');
  }

  if (opp) {
    $('player2Name').textContent = opp.username;
    renderPlayerBoard($('player2Board'), opp.guesses, true);

    let status = 'guessing...';
    if (opp.won) status = '🏆 won!';
    else if (opp.finished) status = 'out of guesses';
    else if (opp.guesses.length === 0) status = 'thinking...';
    else status = `attempt ${opp.guesses.length}/${MAX_ATTEMPTS}`;
    $('player2Status').textContent = status;
    $('player2Status').className = 'player-status' + (opp.won ? ' won' : opp.finished ? ' lost' : '');
  } else {
    $('player2Name').textContent = 'Waiting...';
    $('player2Status').textContent = '';
  }

  gameFinished = state.finished;
});

socket.on('roundStart', ({ timeLeft }) => {
  $('resultModal').classList.remove('active');
  $('gameRoomCode').textContent = currentRoom || '';
  buildBoard($('player1Board'));
  buildBoard($('player2Board'));
  document.querySelectorAll('.key').forEach(k => k.classList.remove('correct', 'present', 'absent'));
  currentGuess = '';
  myAttempts = 0;
  gameFinished = false;
  canType = true;
  updateTimer(timeLeft);
  showScreen('game');
});

socket.on('timer', (timeLeft) => {
  updateTimer(timeLeft);
});

function updateTimer(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  const display = `${m}:${s.toString().padStart(2, '0')}`;
  $('timer').textContent = display;
  if (seconds <= 10) $('timer').classList.add('warning');
  else $('timer').classList.remove('warning');
}

socket.on('roundEnd', ({ word, winner, reason }) => {
  canType = false;
  gameFinished = true;
  $('resultWord').textContent = word.toUpperCase();
  let title = 'Round Over';
  let message = '';

  if (winner === 'draw') {
    title = '🤝 Draw!';
    message = 'You both got it in the same number of tries.';
  } else if (winner === myUsername) {
    title = '🎉 You Won!';
    message = 'Great guessing!';
  } else if (winner) {
    title = '😞 You Lost';
    message = `${winner} got it first.`;
  } else {
    title = 'Round Over';
    message = reason === 'timeout' ? 'Time ran out!' : 'Neither of you got it.';
  }

  $('resultTitle').textContent = title;
  $('resultMessage').textContent = message;
  setTimeout(() => $('resultModal').classList.add('active'), 800);
});

socket.on('opponentLeft', () => {
  toast('Opponent left the room');
  setTimeout(() => {
    leaveRoom();
  }, 1500);
});

socket.on('errorMsg', (msg) => {
  toast(msg);
});

// ===== Rematch =====
$('rematchBtn').addEventListener('click', () => {
  socket.emit('rematch');
  $('resultModal').classList.remove('active');
});

$('exitBtn').addEventListener('click', () => {
  $('resultModal').classList.remove('active');
  leaveRoom();
});

function resetGame() {
  currentGuess = '';
  myAttempts = 0;
  canType = false;
  gameFinished = false;
  $('lobbyError').textContent = '';
  $('roomCode').value = '';
  $('resultModal').classList.remove('active');
  $('rulesModal').classList.remove('active');
}
