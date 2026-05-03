// ===== State =====
const socket = io();
let myId = null;
let currentRoom = null;
let myUsername = '';
let currentGuess = '';
let myAttempts = 0;
let canType = false;
let gameFinished = false;
let gameMode = 'duel'; // 'solo' or 'duel'
let settings = { length: 5, attempts: 6 };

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

// ===== Theme picker =====
const savedTheme = localStorage.getItem('wordleTheme') || 'pastel';
document.body.setAttribute('data-theme', savedTheme);
function setTheme(theme) {
  document.body.setAttribute('data-theme', theme);
  localStorage.setItem('wordleTheme', theme);
  document.querySelectorAll('.theme-option').forEach(opt => {
    opt.classList.toggle('active', opt.dataset.theme === theme);
  });
}
setTheme(savedTheme);

$('themeBtn').addEventListener('click', e => {
  e.stopPropagation();
  $('themeMenu').classList.toggle('active');
});
document.addEventListener('click', e => {
  if (!$('themeMenu').contains(e.target) && e.target !== $('themeBtn')) {
    $('themeMenu').classList.remove('active');
  }
});
document.querySelectorAll('.theme-option').forEach(opt => {
  opt.addEventListener('click', () => {
    setTheme(opt.dataset.theme);
    $('themeMenu').classList.remove('active');
  });
});

// ===== Settings (length & attempts pills) =====
document.querySelectorAll('#lengthPills .pill').forEach(pill => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#lengthPills .pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    settings.length = parseInt(pill.dataset.length, 10);
  });
});
document.querySelectorAll('#attemptsPills .pill').forEach(pill => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#attemptsPills .pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    settings.attempts = parseInt(pill.dataset.attempts, 10);
  });
});

// ===== Lobby actions =====
$('soloBtn').addEventListener('click', () => {
  const username = $('username').value.trim();
  if (!username) {
    $('lobbyError').textContent = 'Please enter a username';
    return;
  }
  myUsername = username;
  socket.emit('createSolo', { username, settings }, (res) => {
    if (res.error) {
      $('lobbyError').textContent = res.error;
    } else {
      currentRoom = res.roomCode;
      gameMode = 'solo';
      // Game starts automatically; the roundStart event handles the screen change
    }
  });
});

$('createBtn').addEventListener('click', () => {
  const username = $('username').value.trim();
  if (!username) {
    $('lobbyError').textContent = 'Please enter a username';
    return;
  }
  myUsername = username;
  socket.emit('createRoom', { username, settings }, (res) => {
    if (res.error) {
      $('lobbyError').textContent = res.error;
    } else {
      currentRoom = res.roomCode;
      gameMode = 'duel';
      $('roomCodeDisplay').textContent = res.roomCode;
      showScreen('waiting');
    }
  });
});

$('joinBtn').addEventListener('click', () => {
  const username = $('username').value.trim();
  const roomCode = $('roomCode').value.trim().toUpperCase();
  if (!username) { $('lobbyError').textContent = 'Please enter a username'; return; }
  if (!roomCode) { $('lobbyError').textContent = 'Please enter a room code'; return; }
  myUsername = username;
  socket.emit('joinRoom', { username, roomCode }, (res) => {
    if (res.error) {
      $('lobbyError').textContent = res.error;
    } else {
      currentRoom = res.roomCode;
      gameMode = 'duel';
      if (res.settings) settings = res.settings;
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
  if (e.key === 'Enter') $('soloBtn').click();
});

$('copyCodeBtn').addEventListener('click', () => {
  if (!currentRoom) return;
  navigator.clipboard.writeText(currentRoom).then(() => {
    $('copyCodeBtn').textContent = 'Copied! ✨';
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
  // Set up grid columns based on word length
  const columns = `repeat(${settings.length}, 1fr)`;
  for (let r = 0; r < settings.attempts; r++) {
    const row = document.createElement('div');
    row.className = 'board-row';
    row.style.gridTemplateColumns = columns;
    for (let c = 0; c < settings.length; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.row = r;
      tile.dataset.col = c;
      row.appendChild(tile);
    }
    boardEl.appendChild(row);
  }
  // The board itself needs aspect-ratio set based on length:attempts
  boardEl.style.aspectRatio = `${settings.length} / ${settings.attempts}`;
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
    if (currentGuess.length !== settings.length) {
      shakeCurrentRow();
      toast(`Need ${settings.length} letters`);
      return;
    }
    submitGuess();
  } else if (key === 'BACK') {
    if (currentGuess.length > 0) {
      currentGuess = currentGuess.slice(0, -1);
      renderCurrentGuess();
    }
  } else if (/^[A-Z]$/.test(key)) {
    if (currentGuess.length < settings.length) {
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
  for (let c = 0; c < settings.length; c++) {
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
}

// ===== Render boards from server state =====
// FIX: Don't clear the in-progress current row when re-rendering opponent's progress.
// We only render up to `guesses.length` rows (the confirmed ones), not the row the
// player is currently typing into.
function renderPlayerBoard(boardEl, guesses, isOpponent, animateLast = false) {
  for (let r = 0; r < settings.attempts; r++) {
    const row = boardEl.children[r];
    if (!row) continue;
    const guess = guesses[r];
    if (guess) {
      // This row is a confirmed guess — render it with feedback
      for (let c = 0; c < settings.length; c++) {
        const tile = row.children[c];
        tile.classList.remove('filled', 'correct', 'present', 'absent', 'revealing');
        tile.textContent = isOpponent ? '' : guess.word[c].toUpperCase();
        tile.classList.add(guess.result[c]);
        if (animateLast && r === guesses.length - 1) {
          tile.style.animationDelay = `${c * 100}ms`;
          tile.classList.add('revealing');
        }
      }
    } else if (!isOpponent && r === myAttempts) {
      // This is the current row I'm typing into — DON'T touch it,
      // let renderCurrentGuess() handle it. Leaves typed letters intact.
      // (do nothing)
    } else {
      // This is an empty future row — make sure it's clear of any stale state
      for (let c = 0; c < settings.length; c++) {
        const tile = row.children[c];
        tile.classList.remove('filled', 'correct', 'present', 'absent', 'revealing');
        if (!tile.classList.contains('filled')) {
          tile.textContent = '';
        }
      }
    }
  }
}

function updateKeyboardColors(myGuesses) {
  const best = {};
  const rank = { correct: 3, present: 2, absent: 1 };
  myGuesses.forEach(g => {
    g.word.split('').forEach((ch, i) => {
      const upper = ch.toUpperCase();
      const newRes = g.result[i];
      const cur = best[upper];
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

function updateHeaderInfo() {
  $('modeTag').textContent = gameMode === 'solo' ? 'Solo' : 'Duel';
  $('settingsTag').textContent = `${settings.length} letters · ${settings.attempts} tries`;
}

// ===== Server events =====
socket.on('connect', () => { myId = socket.id; });

socket.on('roomState', (state) => {
  if (!state) return;
  if (state.settings) settings = state.settings;
  if (state.mode) gameMode = state.mode;

  const me = state.players.find(p => p.id === myId);
  const opp = state.players.find(p => p.id !== myId);

  // Adjust boards container for solo vs duel
  $('boards').classList.toggle('solo', gameMode === 'solo');

  if (state.started && !screens.game.classList.contains('active')) {
    updateHeaderInfo();
    buildBoard($('player1Board'));
    if (gameMode === 'duel') buildBoard($('player2Board'));
    showScreen('game');
  }

  if (me) {
    $('player1Name').textContent = me.username + (gameMode === 'duel' ? ' (you)' : '');
    const prevAttempts = myAttempts;
    myAttempts = me.guesses.length;
    const newGuess = myAttempts > prevAttempts;
    renderPlayerBoard($('player1Board'), me.guesses, false, newGuess);
    updateKeyboardColors(me.guesses);
    if (newGuess) {
      currentGuess = '';
      // Re-render the now-empty current row in case it had stale content
      renderCurrentGuess();
    } else {
      // Important: keep the in-progress letters visible
      renderCurrentGuess();
    }
    canType = state.started && !state.finished && !me.finished;

    let status = 'guessing...';
    if (me.won) status = '🏆 won!';
    else if (me.finished) status = 'out of guesses';
    else status = `${settings.attempts - me.guesses.length} left`;
    $('player1Status').textContent = status;
    $('player1Status').className = 'player-status' + (me.won ? ' won' : me.finished ? ' lost' : '');
  }

  if (opp && gameMode === 'duel') {
    $('player2Name').textContent = opp.username;
    renderPlayerBoard($('player2Board'), opp.guesses, true);
    let status = 'guessing...';
    if (opp.won) status = '🏆 won!';
    else if (opp.finished) status = 'out of guesses';
    else if (opp.guesses.length === 0) status = 'thinking...';
    else status = `attempt ${opp.guesses.length}/${settings.attempts}`;
    $('player2Status').textContent = status;
    $('player2Status').className = 'player-status' + (opp.won ? ' won' : opp.finished ? ' lost' : '');
  } else if (gameMode === 'duel') {
    $('player2Name').textContent = 'Waiting...';
    $('player2Status').textContent = '';
  }

  gameFinished = state.finished;
});

socket.on('roundStart', ({ settings: newSettings, mode }) => {
  if (newSettings) settings = newSettings;
  if (mode) gameMode = mode;
  $('resultModal').classList.remove('active');
  updateHeaderInfo();
  $('boards').classList.toggle('solo', gameMode === 'solo');
  buildBoard($('player1Board'));
  if (gameMode === 'duel') buildBoard($('player2Board'));
  document.querySelectorAll('.key').forEach(k => k.classList.remove('correct', 'present', 'absent'));
  currentGuess = '';
  myAttempts = 0;
  gameFinished = false;
  canType = true;
  showScreen('game');
});

socket.on('roundEnd', ({ word, winner, reason }) => {
  canType = false;
  gameFinished = true;
  $('resultWord').textContent = word.toUpperCase();
  let title, message;

  if (gameMode === 'solo') {
    if (winner === myUsername) {
      title = '🎉 You Won!';
      message = 'Nicely done!';
    } else {
      title = '💔 So close!';
      message = 'Better luck next time!';
    }
  } else {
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
      message = 'Neither of you got it.';
    }
  }
  $('resultTitle').textContent = title;
  $('resultMessage').textContent = message;
  setTimeout(() => $('resultModal').classList.add('active'), 800);
});

socket.on('opponentLeft', () => {
  toast('Opponent left the room');
  setTimeout(() => leaveRoom(), 1500);
});

socket.on('invalidGuess', (msg) => {
  shakeCurrentRow();
  toast(msg || 'Not a real word');
});

// ===== Rematch / exit =====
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
