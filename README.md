# Wordle Duel — Real-Time Multiplayer Wordle

A real-time multiplayer Wordle-style game built with Node.js, Express, and Socket.io. Two players race to guess the same 5-letter word, with side-by-side boards and live progress updates.

## Features

- **Lobby system**: Create a room or join with a 5-character code
- **Real-time gameplay**: See your opponent's progress as they guess (color-coded tiles, hidden letters)
- **Standard Wordle rules**: 6 attempts, green/yellow/gray feedback
- **Countdown timer**: 90 seconds per round
- **Rematch option**: Play again without leaving the room
- **Responsive design**: Works on mobile and desktop, with light/dark mode based on system preference
- **Animations**: Tile flips, row shake on invalid input, pulsing timer warning

## Project Structure

```
wordle-multiplayer/
├── package.json
├── server.js
├── README.md
└── public/
    ├── index.html
    ├── style.css
    └── script.js
```

## How to Run Locally

1. **Install Node.js** (version 14 or higher) from https://nodejs.org

2. **Install dependencies**:
   ```bash
   cd wordle-multiplayer
   npm install
   ```

3. **Start the server**:
   ```bash
   npm start
   ```

4. **Open the game**:
   - Open http://localhost:3000 in two browser windows (or two devices on the same network)
   - In window 1: enter a username and click "Create Room"
   - Share the 5-character room code shown on screen
   - In window 2: enter a username, paste the code, and click "Join"
   - The round starts automatically once both players are in

## How to Play

1. Both players guess the same 5-letter word
2. Each player has 6 attempts and 90 seconds total
3. After each guess:
   - 🟩 Green = correct letter, correct position
   - 🟨 Yellow = correct letter, wrong position
   - ⬜ Gray = letter not in the word
4. You see your opponent's tile colors in real time, but not their actual letters
5. **First to guess wins.** If both succeed, fewest attempts wins. If tied, it's a draw.
6. If both fail or time runs out, the correct word is revealed

## Tech Stack

- **Backend**: Node.js, Express, Socket.io
- **Frontend**: Vanilla HTML, CSS, JavaScript (no build step)

## Customization

- Edit the `WORDS` array in `server.js` to change the word list
- Adjust `ROUND_TIME` in `server.js` to change the timer (default: 90 seconds)
- Adjust `MAX_ATTEMPTS` in `server.js` to change the number of guesses (default: 6)

## Notes

- The server validates all guesses — clients can't cheat by inspecting state
- Only the player who submitted a guess sees their own letters; opponents see colors only
- If a player disconnects mid-game, the remaining player is notified and returned to the lobby
