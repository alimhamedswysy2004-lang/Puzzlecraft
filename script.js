/* ==========================================================================
   PuzzleCraft — Vanilla ES6+ Client-Side Game Suite & Puzzle Studio
   ========================================================================== */
(() => {
  "use strict";

  const STORAGE_KEYS = {
    PREFS: "puzzlecraft_prefs_v1",
    STATS: "puzzlecraft_stats_v1",
    GAMES: "puzzlecraft_active_games_v1",
    CUSTOM: "puzzlecraft_custom_puzzles_v1"
  };

  const DIFF_LABELS = { easy: "سهل", medium: "متوسط", hard: "صعب" };
  const GAME_LABELS = {
    sudoku: "السودوكو",
    memory: "مطابقة الذاكرة",
    maze: "المتاهات الذكية"
  };

  /* ========================================================================
     1. Utilities & Web Storage Persistence
     ======================================================================== */
  const Utils = {
    pad(n) {
      return String(Math.max(0, Math.floor(n))).padStart(2, "0");
    },
    formatTime(sec) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return `${this.pad(m)}:${this.pad(s)}`;
    },
    shuffle(arr) {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
    clone(obj) {
      return JSON.parse(JSON.stringify(obj));
    },
    uid() {
      return `pc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    },
    formatDate(ts) {
      try {
        return new Intl.DateTimeFormat("ar", { dateStyle: "medium" }).format(new Date(ts));
      } catch {
        return new Date(ts).toLocaleDateString();
      }
    },
    escapeHtml(str) {
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }
  };

  const Storage = {
    read(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : Utils.clone(fallback);
      } catch {
        return Utils.clone(fallback);
      }
    },
    write(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Ignore quota errors gracefully
      }
    },
    clearAll() {
      try {
        Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
      } catch {
        // Ignore
      }
    }
  };

  const DEFAULT_PREFS = {
    theme: "light",
    palette: "cobalt",
    highContrast: false,
    largeText: false,
    playerName: "لاعب PuzzleCraft"
  };

  function createEmptyStats() {
    const blankDiff = () => ({ completed: 0, bestTime: null, fewestMoves: null, flawless: 0 });
    const blankGame = () => ({
      easy: blankDiff(),
      medium: blankDiff(),
      hard: blankDiff()
    });
    return {
      totalCompleted: 0,
      totalFlawless: 0,
      currentStreak: 0,
      bestStreak: 0,
      customCreatedCount: 0,
      gamesPlayedByType: { sudoku: 0, memory: 0, maze: 0 },
      records: {
        sudoku: blankGame(),
        memory: blankGame(),
        maze: blankGame()
      },
      achievements: {},
      history: []
    };
  }

  /* ========================================================================
     2. Achievements & Badges Engine
     ======================================================================== */
  const ACHIEVEMENT_DEFS = [
    {
      id: "first_win",
      title: "الخطوة الأولى",
      desc: "إتمام أول لغز بنجاح في أي لعبة.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 2l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17l-5.9 3 1.2-6.5L2.5 8.9 9.1 8 12 2z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`,
      check: (stats) => stats.totalCompleted >= 1
    },
    {
      id: "flawless_logic",
      title: "بلا أخطاء",
      desc: "الفوز في أي لغز دون ارتكاب أي خطأ.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      check: (_stats, ctx) => ctx && ctx.won && ctx.mistakes === 0
    },
    {
      id: "speed_runner",
      title: "سرعة البرق",
      desc: "إتمام لغز في أقل من 60 ثانية.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`,
      check: (_stats, ctx) => ctx && ctx.won && ctx.elapsed < 60
    },
    {
      id: "no_hints",
      title: "اعتماد كلي على العقل",
      desc: "الفوز في مستوى متوسط أو صعب دون استخدام تلميحات.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.9"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
      check: (_stats, ctx) => ctx && ctx.won && ctx.hintsUsed === 0 && (ctx.difficulty === "medium" || ctx.difficulty === "hard")
    },
    {
      id: "sudoku_master",
      title: "عبقري السودوكو",
      desc: "حل لوحة سودوكو 9×9 بمستوى صعب.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.9"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18" stroke="currentColor" stroke-width="1.5"/></svg>`,
      check: (_stats, ctx) => ctx && ctx.won && ctx.gameId === "sudoku" && ctx.difficulty === "hard"
    },
    {
      id: "eidetic_memory",
      title: "ذاكرة فولاذية",
      desc: "الفوز في مطابقة الذاكرة مع خطأين أو أقل.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.9"/></svg>`,
      check: (_stats, ctx) => ctx && ctx.won && ctx.gameId === "memory" && ctx.mistakes <= 2
    },
    {
      id: "maze_navigator",
      title: "خبير المتاهات",
      desc: "اجتياز متاهة صعبة (21×21) بنجاح.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 12h6v-6h6v12h6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      check: (_stats, ctx) => ctx && ctx.won && ctx.gameId === "maze" && ctx.difficulty === "hard"
    },
    {
      id: "triple_threat",
      title: "متعدد المواهب",
      desc: "الفوز مرة واحدة على الأقل في الألعاب الثلاث جميعها.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="7" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="6.5" cy="17" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="17.5" cy="17" r="3" stroke="currentColor" stroke-width="1.8"/></svg>`,
      check: (stats) =>
        stats.gamesPlayedByType.sudoku >= 1 &&
        stats.gamesPlayedByType.memory >= 1 &&
        stats.gamesPlayedByType.maze >= 1
    },
    {
      id: "puzzle_architect",
      title: "صانع الألغاز",
      desc: "تصميم لغز مخصص قابل للحل وحفظه للتحدي.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
      check: (stats) => stats.customCreatedCount >= 1
    },
    {
      id: "dedicated_thinker",
      title: "المثابر",
      desc: "إتمام 10 ألغاز ذهنية إجمالاً.",
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M6 9H4a2 2 0 0 1 0-4h2M18 9h2a2 2 0 0 0 0-4h-2M18 2H6v7a6 6 0 0 0 12 0V2zM12 15v7M8 22h8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
      check: (stats) => stats.totalCompleted >= 10
    }
  ];

  /* ========================================================================
     3. Sudoku Generator, Uniqueness Solver & DOM Renderer
     ======================================================================== */
  const SudokuAlgo = {
    specs(size) {
      return size === 6 ? { size: 6, boxRows: 2, boxCols: 3 } : { size: 9, boxRows: 3, boxCols: 3 };
    },
    isValidPlacement(board, idx, val, size, boxRows, boxCols) {
      const r = Math.floor(idx / size);
      const c = idx % size;
      for (let i = 0; i < size; i++) {
        if (i !== c && board[r * size + i] === val) return false;
        if (i !== r && board[i * size + c] === val) return false;
      }
      const br = Math.floor(r / boxRows) * boxRows;
      const bc = Math.floor(c / boxCols) * boxCols;
      for (let dr = 0; dr < boxRows; dr++) {
        for (let dc = 0; dc < boxCols; dc++) {
          const checkIdx = (br + dr) * size + (bc + dc);
          if (checkIdx !== idx && board[checkIdx] === val) return false;
        }
      }
      return true;
    },
    getCandidates(board, idx, size, boxRows, boxCols) {
      const list = [];
      for (let v = 1; v <= size; v++) {
        if (this.isValidPlacement(board, idx, v, size, boxRows, boxCols)) {
          list.push(v);
        }
      }
      return list;
    },
    solveCount(board, size, boxRows, boxCols, limit = 2, captureSolution = null) {
      let bestIdx = -1;
      let bestCands = null;

      for (let i = 0; i < size * size; i++) {
        if (board[i] === 0) {
          const cands = this.getCandidates(board, i, size, boxRows, boxCols);
          if (cands.length === 0) return 0;
          if (!bestCands || cands.length < bestCands.length) {
            bestIdx = i;
            bestCands = cands;
            if (cands.length === 1) break;
          }
        }
      }

      if (bestIdx === -1) {
        if (captureSolution && !captureSolution.solution) {
          captureSolution.solution = [...board];
        }
        return 1;
      }

      let count = 0;
      const ordered = captureSolution && captureSolution.randomize ? Utils.shuffle(bestCands) : bestCands;
      for (const val of ordered) {
        board[bestIdx] = val;
        count += this.solveCount(board, size, boxRows, boxCols, limit - count, captureSolution);
        board[bestIdx] = 0;
        if (count >= limit) break;
      }
      return count;
    },
    hasInitialConflicts(board, size, boxRows, boxCols) {
      for (let i = 0; i < board.length; i++) {
        if (board[i] !== 0 && !this.isValidPlacement(board, i, board[i], size, boxRows, boxCols)) {
          return true;
        }
      }
      return false;
    },
    generate(difficulty) {
      const config = {
        easy: { size: 6, blanks: 14 },
        medium: { size: 9, blanks: 42 },
        hard: { size: 9, blanks: 52 }
      }[difficulty];
      const { size, boxRows, boxCols } = this.specs(config.size);

      const seedBoard = new Array(size * size).fill(0);
      const capture = { solution: null, randomize: true };
      this.solveCount(seedBoard, size, boxRows, boxCols, 1, capture);
      const solution = capture.solution;

      const puzzle = [...solution];
      const positions = Utils.shuffle(Array.from({ length: size * size }, (_, i) => i));
      let removed = 0;

      for (const pos of positions) {
        if (removed >= config.blanks) break;
        const backup = puzzle[pos];
        puzzle[pos] = 0;
        const test = [...puzzle];
        if (this.solveCount(test, size, boxRows, boxCols, 2) === 1) {
          removed++;
        } else {
          puzzle[pos] = backup;
        }
      }

      return { size, boxRows, boxCols, givens: puzzle, solution, blanks: removed };
    }
  };

  /* ========================================================================
     4. Memory Match Symbols (Crisp Geometric Inline SVGs)
     ======================================================================== */
  const MEMORY_SYMBOLS = [
    { id: "compass", label: "بوصلة", svg: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.9"/><polygon points="15.5,8.5 13.4,13.4 8.5,15.5 10.6,10.6" fill="currentColor"/></svg>` },
    { id: "hex", label: "سداسي", svg: `<svg viewBox="0 0 24 24" fill="none"><polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>` },
    { id: "star", label: "نجمة", svg: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 2.5l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4L12 17l-5.7 3.1 1.1-6.4L2.8 9.2l6.4-.9L12 2.5z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>` },
    { id: "prism", label: "منشور", svg: `<svg viewBox="0 0 24 24" fill="none"><polygon points="12,3 21,19 3,19" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 3v16" stroke="currentColor" stroke-width="1.6"/></svg>` },
    { id: "moon", label: "هلال", svg: `<svg viewBox="0 0 24 24" fill="none"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>` },
    { id: "hourglass", label: "ساعة", svg: `<svg viewBox="0 0 24 24" fill="none"><path d="M6 3h12M6 21h12M7 3c0 5 5 6.5 5 9s-5 4-5 9M17 3c0 5-5 6.5-5 9s5 4 5 9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>` },
    { id: "atom", label: "ذرة", svg: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="2" fill="currentColor"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(35 12 12)" stroke="currentColor" stroke-width="1.7"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-35 12 12)" stroke="currentColor" stroke-width="1.7"/></svg>` },
    { id: "crown", label: "تاج", svg: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>` },
    { id: "diamond", label: "ماسة", svg: `<svg viewBox="0 0 24 24" fill="none"><polygon points="6,4 18,4 22,9.5 12,21 2,9.5" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M2 9.5h20" stroke="currentColor" stroke-width="1.6"/></svg>` },
    { id: "anchor", label: "مرساة", svg: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="5" r="2.2" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V21M8 11h8M5 14a7 7 0 0 0 14 0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>` },
    { id: "leaf", label: "ورقة", svg: `<svg viewBox="0 0 24 24" fill="none"><path d="M19 4C11 4 5 9 5 17c0 1 .2 2 .5 2.5C6 19.8 7 20 8 20c8 0 12-6 11-16z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M5 19L15 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>` },
    { id: "infinity", label: "لانهاية", svg: `<svg viewBox="0 0 24 24" fill="none"><path d="M18.18 8c2.11 0 3.82 1.79 3.82 4s-1.71 4-3.82 4c-2.6 0-4.18-2.4-6.18-4-2-1.6-3.58-4-6.18-4C3.71 8 2 9.79 2 12s1.71 4 3.82 4c2.6 0 4.18-2.4 6.18-4 2-1.6 3.58-4 6.18-4z" stroke="currentColor" stroke-width="1.9"/></svg>` }
  ];

  /* ========================================================================
     5. Maze Generator & BFS Pathfinder
     ======================================================================== */
  const MazeAlgo = {
    generate(size, difficulty = "medium") {
      // Grid: 1 = wall, 0 = path
      const grid = Array.from({ length: size }, () => new Array(size).fill(1));
      const stack = [[1, 1]];
      grid[1][1] = 0;

      const dirs = [
        [0, -2],
        [2, 0],
        [0, 2],
        [-2, 0]
      ];

      while (stack.length > 0) {
        const [r, c] = stack[stack.length - 1];
        const shuffled = Utils.shuffle(dirs);
        let carved = false;

        for (const [dr, dc] of shuffled) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr > 0 && nr < size - 1 && nc > 0 && nc < size - 1 && grid[nr][nc] === 1) {
            grid[r + dr / 2][c + dc / 2] = 0;
            grid[nr][nc] = 0;
            stack.push([nr, nc]);
            carved = true;
            break;
          }
        }
        if (!carved) stack.pop();
      }

      // Easy mode opens 2 extra internal connectors for a gentler maze
      if (difficulty === "easy") {
        let opened = 0;
        for (let r = 2; r < size - 2 && opened < 2; r += 2) {
          for (let c = 2; c < size - 2 && opened < 2; c += 2) {
            if (grid[r][c] === 1 && grid[r - 1][c] === 0 && grid[r + 1][c] === 0) {
              grid[r][c] = 0;
              opened++;
            }
          }
        }
      }

      const start = [1, 1];
      const goal = [size - 2, size - 2];
      grid[start[0]][start[1]] = 0;
      grid[goal[0]][goal[1]] = 0;

      return { size, grid, start, goal };
    },
    findShortestPath(grid, start, goal) {
      const size = grid.length;
      if (grid[start[0]]?.[start[1]] !== 0 || grid[goal[0]]?.[goal[1]] !== 0) return null;

      const queue = [[start[0], start[1]]];
      const visited = Array.from({ length: size }, () => new Array(size).fill(false));
      const parent = Array.from({ length: size }, () => new Array(size).fill(null));
      visited[start[0]][start[1]] = true;

      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      let head = 0;

      while (head < queue.length) {
        const [r, c] = queue[head++];
        if (r === goal[0] && c === goal[1]) {
          const path = [];
          let cur = [r, c];
          while (cur) {
            path.push(cur);
            cur = parent[cur[0]][cur[1]];
          }
          return path.reverse();
        }
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && !visited[nr][nc] && grid[nr][nc] === 0) {
            visited[nr][nc] = true;
            parent[nr][nc] = [r, c];
            queue.push([nr, nc]);
          }
        }
      }
      return null;
    }
  };

  /* ========================================================================
     6. Main Application Controller
     ======================================================================== */
  class PuzzleCraftApp {
    constructor() {
      this.prefs = Storage.read(STORAGE_KEYS.PREFS, DEFAULT_PREFS);
      this.stats = Storage.read(STORAGE_KEYS.STATS, createEmptyStats());
      this.savedGames = Storage.read(STORAGE_KEYS.GAMES, {});
      this.customPuzzles = Storage.read(STORAGE_KEYS.CUSTOM, []);

      this.activeView = "play";
      this.activeGameId = "sudoku";
      this.activeDifficulty = "easy";
      this.state = null; // Current live game state
      this.timerHandle = null;
      this.sudokuNotesMode = false;
      this.selectedSudokuCell = null;
      this.memoryLocked = false;
      this.hintHighlightCells = new Set();
      this.hintTimerHandle = null;
      this.isCustomChallenge = false;
      this.customMeta = null;

      // Custom Creator state
      this.creatorType = "maze";
      this.creatorMazeSize = 13;
      this.creatorMazeTool = "wall";
      this.creatorMazeDrawing = false;
      this.creatorMazeGridData = [];
      this.creatorMazeStart = [1, 1];
      this.creatorMazeEnd = [11, 11];
      this.creatorMazeVerifiedPath = [];

      this.creatorSudokuSize = 9;
      this.creatorSudokuBoard = [];
      this.creatorSudokuSelected = 0;

      // Extensible Game Registry (demonstrates multi-game architecture)
      this.gameRegistry = {
        sudoku: {
          title: "السودوكو",
          guide: "املأ الخلايا الفارغة بالأرقام بحيث لا يتكرر أي رقم في نفس الصف أو العمود أو المربع الفرعي. استخدم لوحة المفاتيح أو أزرار الأرقام.",
          specs: {
            easy: "شبكة 6×6 • 14 خانة فارغة",
            medium: "شبكة 9×9 • 42 خانة فارغة",
            hard: "شبكة 9×9 • 52 خانة فارغة"
          }
        },
        memory: {
          title: "مطابقة الذاكرة",
          guide: "اقلب بطاقتين في كل محاولة للعثور على الرموز المتطابقة بأقل عدد من المحاولات والأخطاء.",
          specs: {
            easy: "شبكة 4×3 • 6 أزواج",
            medium: "شبكة 4×4 • 8 أزواج",
            hard: "شبكة 6×4 • 12 زوجاً"
          }
        },
        maze: {
          title: "المتاهات الذكية",
          guide: "حرّك النقطة من البداية إلى الهدف عبر الأسهم أو أزرار الحركة أو بالنقر على الخلية المجاورة دون الاصطدام بالجدران.",
          specs: {
            easy: "متاهة 9×9 • تمهيدية",
            medium: "متاهة 15×15 • متشعبة",
            hard: "متاهة 21×21 • متقدمة"
          }
        }
      };

      this.cacheDom();
      this.applyPreferences();
      this.bindEvents();
      this.initCreatorData();
      this.loadOrCreateGame("sudoku", "easy");
      this.updateResumeBadges();
    }

    cacheDom() {
      this.dom = {
        root: document.documentElement,
        navTabs: document.querySelectorAll(".nav-tab"),
        views: document.querySelectorAll(".view-section"),
        gameTabs: document.querySelectorAll(".game-tab"),
        diffBtns: document.querySelectorAll(".diff-btn"),
        gridSpecPill: document.getElementById("gridSpecPill"),
        statTimer: document.getElementById("statTimer"),
        statMoves: document.getElementById("statMoves"),
        statMistakes: document.getElementById("statMistakes"),
        hintBtn: document.getElementById("hintBtn"),
        hintBtnCount: document.getElementById("hintBtnCount"),
        pauseBtn: document.getElementById("pauseBtn"),
        newGameBtn: document.getElementById("newGameBtn"),
        feedbackBanner: document.getElementById("gameFeedbackBanner"),
        feedbackText: document.getElementById("gameFeedbackText"),
        pauseOverlay: document.getElementById("pauseOverlay"),
        resumeFromPauseBtn: document.getElementById("resumeFromPauseBtn"),
        boardMount: document.getElementById("gameBoardMount"),
        subControlsMount: document.getElementById("gameSubControlsMount"),
        guideTitle: document.getElementById("gameGuideTitle"),
        guideText: document.getElementById("gameGuideText"),
        customBanner: document.getElementById("customChallengeBanner"),
        customChallengeTitle: document.getElementById("customChallengeTitle"),
        exitCustomChallengeBtn: document.getElementById("exitCustomChallengeBtn"),

        // Theme & Appearance
        themeToggleBtn: document.getElementById("themeToggleBtn"),
        themeSunIcon: document.getElementById("themeSunIcon"),
        themeMoonIcon: document.getElementById("themeMoonIcon"),
        appearanceBtn: document.getElementById("appearanceBtn"),
        appearanceModal: document.getElementById("appearanceModal"),
        closeAppearanceBtn: document.getElementById("closeAppearanceBtn"),
        themeChoiceBtns: document.querySelectorAll("[data-theme-choice]"),
        paletteChoiceBtns: document.querySelectorAll("[data-palette-choice]"),
        highContrastToggle: document.getElementById("highContrastToggle"),
        largeTextToggle: document.getElementById("largeTextToggle"),

        // Result Modal
        resultModal: document.getElementById("resultModal"),
        resultBadgeIcon: document.getElementById("resultModalBadgeIcon"),
        resultTitle: document.getElementById("resultModalTitle"),
        resultSubtitle: document.getElementById("resultModalSubtitle"),
        resultStats: document.getElementById("resultModalStats"),
        resultNewAchievements: document.getElementById("resultModalNewAchievements"),
        resultPlayAgainBtn: document.getElementById("resultPlayAgainBtn"),
        resultExportCardBtn: document.getElementById("resultExportCardBtn"),
        resultCloseBtn: document.getElementById("resultCloseBtn"),

        // Scorecard Modal
        openScorecardBtn: document.getElementById("openScorecardBtn"),
        scorecardModal: document.getElementById("scorecardModal"),
        closeScorecardBtn: document.getElementById("closeScorecardBtn"),
        scorecardPlayerName: document.getElementById("scorecardPlayerName"),
        printableScorecard: document.getElementById("printableScorecard"),
        copyScorecardBtn: document.getElementById("copyScorecardBtn"),
        printScorecardBtn: document.getElementById("printScorecardBtn"),

        // Stats View
        kpiTotalCompleted: document.getElementById("kpiTotalCompleted"),
        kpiTotalFlawless: document.getElementById("kpiTotalFlawless"),
        kpiBestStreak: document.getElementById("kpiBestStreak"),
        kpiBadgesUnlocked: document.getElementById("kpiBadgesUnlocked"),
        recordsGridMount: document.getElementById("recordsGridMount"),
        achievementsGridMount: document.getElementById("achievementsGridMount"),
        recentHistoryMount: document.getElementById("recentHistoryMount"),
        statsExportScorecardBtn: document.getElementById("statsExportScorecardBtn"),
        resetAllDataBtn: document.getElementById("resetAllDataBtn"),
        confirmResetModal: document.getElementById("confirmResetModal"),
        confirmResetExecuteBtn: document.getElementById("confirmResetExecuteBtn"),
        confirmResetCancelBtn: document.getElementById("confirmResetCancelBtn"),

        // Creator View
        creatorTypeBtns: document.querySelectorAll(".creator-type-btn"),
        creatorMazePanel: document.getElementById("creatorMazePanel"),
        creatorSudokuPanel: document.getElementById("creatorSudokuPanel"),
        creatorMazeSizeSelect: document.getElementById("creatorMazeSizeSelect"),
        mazeToolBtns: document.querySelectorAll("[data-maze-tool]"),
        creatorMazeSeedBtn: document.getElementById("creatorMazeSeedBtn"),
        creatorMazeClearBtn: document.getElementById("creatorMazeClearBtn"),
        creatorMazeGrid: document.getElementById("creatorMazeGrid"),
        creatorSudokuSizeSelect: document.getElementById("creatorSudokuSizeSelect"),
        creatorSudokuSeedBtn: document.getElementById("creatorSudokuSeedBtn"),
        creatorSudokuClearBtn: document.getElementById("creatorSudokuClearBtn"),
        creatorSudokuGrid: document.getElementById("creatorSudokuGrid"),
        creatorSudokuPad: document.getElementById("creatorSudokuPad"),
        creatorPuzzleNameInput: document.getElementById("creatorPuzzleNameInput"),
        creatorVerifyStatus: document.getElementById("creatorVerifyStatus"),
        creatorVerifyBtn: document.getElementById("creatorVerifyBtn"),
        creatorLaunchBtn: document.getElementById("creatorLaunchBtn"),
        savedCustomPuzzlesList: document.getElementById("savedCustomPuzzlesList"),

        toastContainer: document.getElementById("toastContainer")
      };
    }

    bindEvents() {
      document.getElementById("brandHomeBtn").addEventListener("click", () => this.switchView("play"));

      this.dom.navTabs.forEach((btn) => {
        btn.addEventListener("click", () => this.switchView(btn.dataset.view));
      });

      this.dom.gameTabs.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.isCustomChallenge = false;
          this.customMeta = null;
          this.loadOrCreateGame(btn.dataset.game, this.activeDifficulty);
        });
      });

      this.dom.diffBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.isCustomChallenge = false;
          this.customMeta = null;
          this.startFreshGame(this.activeGameId, btn.dataset.diff);
        });
      });

      this.dom.newGameBtn.addEventListener("click", () => {
        if (this.isCustomChallenge && this.customMeta) {
          this.launchCustomPuzzle(this.customMeta);
        } else {
          this.startFreshGame(this.activeGameId, this.activeDifficulty);
        }
      });

      this.dom.hintBtn.addEventListener("click", () => this.triggerSmartHint());
      this.dom.pauseBtn.addEventListener("click", () => this.togglePause());
      this.dom.resumeFromPauseBtn.addEventListener("click", () => this.togglePause(false));
      this.dom.exitCustomChallengeBtn.addEventListener("click", () => {
        this.isCustomChallenge = false;
        this.customMeta = null;
        this.loadOrCreateGame(this.activeGameId, this.activeDifficulty);
      });

      // Theme & Accessibility
      this.dom.themeToggleBtn.addEventListener("click", () => {
        this.prefs.theme = this.prefs.theme === "light" ? "dark" : "light";
        this.saveAndApplyPrefs();
      });

      this.dom.appearanceBtn.addEventListener("click", () => this.openModal(this.dom.appearanceModal));
      this.dom.closeAppearanceBtn.addEventListener("click", () => this.closeModal(this.dom.appearanceModal));

      this.dom.themeChoiceBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.prefs.theme = btn.dataset.themeChoice;
          this.saveAndApplyPrefs();
        });
      });

      this.dom.paletteChoiceBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.prefs.palette = btn.dataset.paletteChoice;
          this.saveAndApplyPrefs();
        });
      });

      this.dom.highContrastToggle.addEventListener("change", (e) => {
        this.prefs.highContrast = e.target.checked;
        this.saveAndApplyPrefs();
      });

      this.dom.largeTextToggle.addEventListener("change", (e) => {
        this.prefs.largeText = e.target.checked;
        this.saveAndApplyPrefs();
      });

      // Result Modal
      this.dom.resultPlayAgainBtn.addEventListener("click", () => {
        this.closeModal(this.dom.resultModal);
        if (this.isCustomChallenge && this.customMeta) {
          this.launchCustomPuzzle(this.customMeta);
        } else {
          this.startFreshGame(this.activeGameId, this.activeDifficulty);
        }
      });
      this.dom.resultExportCardBtn.addEventListener("click", () => {
        this.closeModal(this.dom.resultModal);
        this.openScorecard();
      });
      this.dom.resultCloseBtn.addEventListener("click", () => this.closeModal(this.dom.resultModal));

      // Scorecard Modal
      this.dom.openScorecardBtn.addEventListener("click", () => this.openScorecard());
      this.dom.statsExportScorecardBtn.addEventListener("click", () => this.openScorecard());
      this.dom.closeScorecardBtn.addEventListener("click", () => this.closeModal(this.dom.scorecardModal));
      this.dom.scorecardPlayerName.addEventListener("input", (e) => {
        this.prefs.playerName = e.target.value.trim() || "لاعب PuzzleCraft";
        Storage.write(STORAGE_KEYS.PREFS, this.prefs);
        this.renderScorecardContent();
      });
      this.dom.copyScorecardBtn.addEventListener("click", () => this.copyScorecardText());
      this.dom.printScorecardBtn.addEventListener("click", () => window.print());

      // Reset Confirmation
      this.dom.resetAllDataBtn.addEventListener("click", () => this.openModal(this.dom.confirmResetModal));
      this.dom.confirmResetCancelBtn.addEventListener("click", () => this.closeModal(this.dom.confirmResetModal));
      this.dom.confirmResetExecuteBtn.addEventListener("click", () => {
        Storage.clearAll();
        this.stats = createEmptyStats();
        this.savedGames = {};
        this.customPuzzles = [];
        this.closeModal(this.dom.confirmResetModal);
        this.renderStatsView();
        this.renderSavedCustomPuzzles();
        this.updateResumeBadges();
        this.startFreshGame(this.activeGameId, this.activeDifficulty);
        this.showToast("تم مسح جميع السجلات وإعادة ضبط المنصة.");
      });

      // Modal backdrop click & Escape key
      [this.dom.appearanceModal, this.dom.resultModal, this.dom.scorecardModal, this.dom.confirmResetModal].forEach((m) => {
        m.addEventListener("click", (e) => {
          if (e.target === m) this.closeModal(m);
        });
      });

      // Global Keyboard handling (Sudoku & Maze + Esc)
      window.addEventListener("keydown", (e) => this.handleKeyDown(e));
      window.addEventListener("mouseup", () => {
        this.creatorMazeDrawing = false;
      });
      window.addEventListener("beforeunload", () => this.persistCurrentGame());

      // Creator Events
      this.bindCreatorEvents();
    }

    /* ======================================================================
       Preferences & Theme Management
       ====================================================================== */
    saveAndApplyPrefs() {
      Storage.write(STORAGE_KEYS.PREFS, this.prefs);
      this.applyPreferences();
    }

    applyPreferences() {
      const { theme, palette, highContrast, largeText, playerName } = this.prefs;
      this.dom.root.setAttribute("data-theme", theme);
      this.dom.root.setAttribute("data-palette", palette);
      this.dom.root.setAttribute("data-contrast", highContrast ? "high" : "normal");
      this.dom.root.setAttribute("data-font-size", largeText ? "large" : "normal");

      const isDark = theme === "dark";
      this.dom.themeSunIcon.classList.toggle("is-hidden", isDark);
      this.dom.themeMoonIcon.classList.toggle("is-hidden", !isDark);

      this.dom.themeChoiceBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.themeChoice === theme));
      this.dom.paletteChoiceBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.paletteChoice === palette));
      this.dom.highContrastToggle.checked = Boolean(highContrast);
      this.dom.largeTextToggle.checked = Boolean(largeText);
      this.dom.scorecardPlayerName.value = playerName || "لاعب PuzzleCraft";
    }

    /* ======================================================================
       Navigation & Modals
       ====================================================================== */
    switchView(viewId) {
      this.activeView = viewId;
      this.dom.navTabs.forEach((b) => b.classList.toggle("is-active", b.dataset.view === viewId));
      this.dom.views.forEach((v) => v.classList.toggle("is-active", v.dataset.viewPanel === viewId));

      if (viewId !== "play" && this.state && !this.state.finished && !this.state.paused) {
        this.togglePause(true);
      }
      if (viewId === "stats") {
        this.renderStatsView();
      }
      if (viewId === "creator") {
        this.renderSavedCustomPuzzles();
      }
    }

    openModal(el) {
      el.classList.remove("is-hidden");
    }

    closeModal(el) {
      el.classList.add("is-hidden");
    }

    showToast(message) {
      const item = document.createElement("div");
      item.className = "toast-item";
      item.textContent = message;
      this.dom.toastContainer.appendChild(item);
      setTimeout(() => {
        item.remove();
      }, 3600);
    }

    setFeedback(text, tone = "neutral") {
      this.dom.feedbackBanner.className = "feedback-banner";
      if (tone === "error") this.dom.feedbackBanner.classList.add("is-error");
      if (tone === "success") this.dom.feedbackBanner.classList.add("is-success");
      if (tone === "hint") this.dom.feedbackBanner.classList.add("is-hint");
      this.dom.feedbackText.textContent = text;
    }

    /* ======================================================================
       Timer & Persistence Lifecycle
       ====================================================================== */
    stopTimer() {
      if (this.timerHandle) {
        clearInterval(this.timerHandle);
        this.timerHandle = null;
      }
    }

    startTimer() {
      this.stopTimer();
      this.timerHandle = setInterval(() => {
        if (!this.state || this.state.paused || this.state.finished || this.activeView !== "play") return;
        this.state.elapsed += 1;
        this.dom.statTimer.textContent = Utils.formatTime(this.state.elapsed);
        if (this.state.elapsed % 3 === 0) {
          this.persistCurrentGame();
        }
      }, 1000);
    }

    persistCurrentGame() {
      if (this.isCustomChallenge || !this.state) return;
      if (this.state.finished) {
        delete this.savedGames[this.activeGameId];
      } else {
        this.savedGames[this.activeGameId] = Utils.clone(this.state);
      }
      Storage.write(STORAGE_KEYS.GAMES, this.savedGames);
      this.updateResumeBadges();
    }

    updateResumeBadges() {
      ["sudoku", "memory", "maze"].forEach((id) => {
        const badge = document.getElementById(`resumeBadge${id.charAt(0).toUpperCase() + id.slice(1)}`);
        if (badge) {
          const hasActive = Boolean(this.savedGames[id] && !this.savedGames[id].finished);
          badge.classList.toggle("is-hidden", !hasActive);
        }
      });
    }

    togglePause(forceState = null) {
      if (!this.state || this.state.finished) return;
      this.state.paused = forceState !== null ? forceState : !this.state.paused;
      this.dom.pauseOverlay.classList.toggle("is-hidden", !this.state.paused);
      this.dom.pauseBtn.textContent = this.state.paused ? "استئناف" : "إيقاف مؤقت";
      this.persistCurrentGame();
    }

    /* ======================================================================
       Game Lifecycle: Load / Start Fresh / Render Telemetry
       ====================================================================== */
    loadOrCreateGame(gameId, fallbackDiff) {
      this.activeGameId = gameId;
      const saved = this.savedGames[gameId];
      if (saved && !saved.finished) {
        this.state = Utils.clone(saved);
        this.state.paused = false;
        if (this.state.gameId === "memory") {
          this.state.mismatchPair = null;
          this.state.peekPair = null;
          if (Array.isArray(this.state.flipped) && this.state.flipped.length >= 2) {
            this.state.flipped = [];
          }
        }
        this.activeDifficulty = this.state.difficulty || fallbackDiff;
        this.setFeedback("تم استرجاع جولتك السابقة تلقائياً — واصل التحدي!", "success");
      } else {
        this.startFreshGame(gameId, fallbackDiff, false);
        return;
      }
      this.afterStateReady();
    }

    startFreshGame(gameId, difficulty, announce = true) {
      this.activeGameId = gameId;
      this.activeDifficulty = difficulty;
      this.selectedSudokuCell = null;
      this.sudokuNotesMode = false;
      this.memoryLocked = false;
      this.hintHighlightCells.clear();

      if (gameId === "sudoku") {
        const data = SudokuAlgo.generate(difficulty);
        this.state = {
          gameId: "sudoku",
          difficulty,
          size: data.size,
          boxRows: data.boxRows,
          boxCols: data.boxCols,
          givens: data.givens,
          board: [...data.givens],
          solution: data.solution,
          notes: Array.from({ length: data.size * data.size }, () => []),
          errorIndices: [],
          elapsed: 0,
          moves: 0,
          mistakes: 0,
          maxMistakes: difficulty === "hard" ? 3 : 5,
          hintsLeft: 3,
          hintsUsed: 0,
          paused: false,
          finished: false
        };
      } else if (gameId === "memory") {
        const cfg = {
          easy: { pairs: 6, cols: 4, maxMistakes: 10 },
          medium: { pairs: 8, cols: 4, maxMistakes: 14 },
          hard: { pairs: 12, cols: 6, maxMistakes: 20 }
        }[difficulty];
        const chosen = Utils.shuffle(MEMORY_SYMBOLS).slice(0, cfg.pairs);
        const deck = Utils.shuffle([...chosen, ...chosen]).map((sym, idx) => ({
          uid: idx,
          symbolId: sym.id,
          label: sym.label
        }));
        this.state = {
          gameId: "memory",
          difficulty,
          cols: cfg.cols,
          pairs: cfg.pairs,
          deck,
          flipped: [],
          matched: [],
          elapsed: 0,
          moves: 0,
          mistakes: 0,
          maxMistakes: cfg.maxMistakes,
          hintsLeft: 2,
          hintsUsed: 0,
          paused: false,
          finished: false
        };
      } else if (gameId === "maze") {
        const cfg = {
          easy: { size: 9, maxMistakes: 6 },
          medium: { size: 15, maxMistakes: 5 },
          hard: { size: 21, maxMistakes: 4 }
        }[difficulty];
        const maze = MazeAlgo.generate(cfg.size, difficulty);
        const optimal = MazeAlgo.findShortestPath(maze.grid, maze.start, maze.goal);
        this.state = {
          gameId: "maze",
          difficulty,
          size: maze.size,
          grid: maze.grid,
          player: [...maze.start],
          goal: [...maze.goal],
          visited: [`${maze.start[0]},${maze.start[1]}`],
          optimalSteps: optimal ? optimal.length - 1 : maze.size * 2,
          elapsed: 0,
          moves: 0,
          mistakes: 0,
          maxMistakes: cfg.maxMistakes,
          hintsLeft: 3,
          hintsUsed: 0,
          paused: false,
          finished: false
        };
      }

      this.persistCurrentGame();
      if (announce) {
        this.setFeedback(`تم توليد لغز ${GAME_LABELS[gameId]} جديد بمستوى (${DIFF_LABELS[difficulty]}).`);
      } else {
        this.setFeedback(`بدأت جولة ${GAME_LABELS[gameId]} (${DIFF_LABELS[difficulty]}) — يتم حفظ تقدمك تلقائياً.`);
      }
      this.afterStateReady();
    }

    afterStateReady() {
      const reg = this.gameRegistry[this.activeGameId];
      this.dom.gameTabs.forEach((b) => {
        const active = b.dataset.game === this.activeGameId;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });

      this.dom.diffBtns.forEach((b) => {
        b.classList.toggle("is-active", b.dataset.diff === this.activeDifficulty);
      });

      this.dom.customBanner.classList.toggle("is-hidden", !this.isCustomChallenge);
      if (this.isCustomChallenge && this.customMeta) {
        this.dom.customChallengeTitle.textContent = this.customMeta.name;
        this.dom.gridSpecPill.textContent =
          this.customMeta.type === "maze"
            ? `متاهة مخصصة ${this.state.size}×${this.state.size}`
            : `سودوكو مخصصة ${this.state.size}×${this.state.size}`;
      } else {
        this.dom.gridSpecPill.textContent = reg.specs[this.activeDifficulty];
      }

      this.dom.guideTitle.textContent = `قواعد ${reg.title}:`;
      this.dom.guideText.textContent = reg.guide;
      this.dom.pauseOverlay.classList.toggle("is-hidden", !this.state.paused);
      this.dom.pauseBtn.textContent = this.state.paused ? "استئناف" : "إيقاف مؤقت";

      this.updateTelemetry();
      this.renderActiveBoard();
      this.startTimer();
    }

    updateTelemetry() {
      if (!this.state) return;
      this.dom.statTimer.textContent = Utils.formatTime(this.state.elapsed);
      this.dom.statMoves.textContent = String(this.state.moves);
      this.dom.statMistakes.textContent = `${this.state.mistakes} / ${this.state.maxMistakes}`;
      this.dom.hintBtnCount.textContent = String(this.state.hintsLeft);
      this.dom.hintBtn.disabled = this.state.hintsLeft <= 0 || this.state.finished;
    }

    /* ======================================================================
       Render Active Game Board (Pure DOM Manipulation)
       ====================================================================== */
    renderActiveBoard() {
      this.dom.boardMount.innerHTML = "";
      this.dom.subControlsMount.innerHTML = "";

      if (this.activeGameId === "sudoku") this.renderSudokuBoard();
      else if (this.activeGameId === "memory") this.renderMemoryBoard();
      else if (this.activeGameId === "maze") this.renderMazeBoard();
    }

    /* ---------------- SUDOKU RENDER & INTERACTION ---------------- */
    renderSudokuBoard() {
      this.dom.boardMount.innerHTML = "";
      this.dom.subControlsMount.innerHTML = "";
      const st = this.state;
      const grid = document.createElement("div");
      grid.className = "sudoku-grid";
      grid.style.gridTemplateColumns = `repeat(${st.size}, 1fr)`;

      const sel = this.selectedSudokuCell;
      const selR = sel !== null ? Math.floor(sel / st.size) : -1;
      const selC = sel !== null ? sel % st.size : -1;
      const selBoxR = sel !== null ? Math.floor(selR / st.boxRows) : -1;
      const selBoxC = sel !== null ? Math.floor(selC / st.boxCols) : -1;
      const selVal = sel !== null ? st.board[sel] : 0;

      for (let i = 0; i < st.size * st.size; i++) {
        const r = Math.floor(i / st.size);
        const c = i % st.size;
        const val = st.board[i];
        const isGiven = st.givens[i] !== 0;

        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "sudoku-cell";
        cell.setAttribute("aria-label", `صف ${r + 1} عمود ${c + 1}`);

        if ((c + 1) % st.boxCols === 0 && c < st.size - 1) cell.classList.add("box-right");
        if ((r + 1) % st.boxRows === 0 && r < st.size - 1) cell.classList.add("box-bottom");
        if (isGiven) cell.classList.add("is-given");

        if (sel !== null) {
          const sameBox = Math.floor(r / st.boxRows) === selBoxR && Math.floor(c / st.boxCols) === selBoxC;
          if (i === sel) cell.classList.add("is-selected");
          else if (r === selR || c === selC || sameBox) cell.classList.add("is-peer");
          if (selVal !== 0 && val === selVal && i !== sel) cell.classList.add("is-same-val");
        }

        // Check real-time logical conflict or error
        if (val !== 0 && !isGiven) {
          const conflict = !SudokuAlgo.isValidPlacement(st.board, i, val, st.size, st.boxRows, st.boxCols);
          if (conflict) cell.classList.add("is-conflict");
          if (st.errorIndices.includes(i)) cell.classList.add("is-error");
        }
        if (this.hintHighlightCells.has(i)) cell.classList.add("is-hint-flash");

        if (val !== 0) {
          cell.textContent = String(val);
        } else if (st.notes[i] && st.notes[i].length > 0) {
          const notesWrap = document.createElement("div");
          notesWrap.className = `sudoku-notes notes-${st.size}`;
          for (let n = 1; n <= st.size; n++) {
            const sp = document.createElement("span");
            sp.textContent = st.notes[i].includes(n) ? String(n) : "";
            notesWrap.appendChild(sp);
          }
          cell.appendChild(notesWrap);
        }

        cell.addEventListener("click", () => {
          this.selectedSudokuCell = i;
          this.renderSudokuBoard();
        });

        grid.appendChild(cell);
      }

      this.dom.boardMount.appendChild(grid);

      // Subcontrols: Notes toggle + Erase + Numpad
      const wrap = document.createElement("div");
      wrap.className = "sudoku-controls-wrap";

      const toolRow = document.createElement("div");
      toolRow.className = "sudoku-tool-row";

      const notesBtn = document.createElement("button");
      notesBtn.type = "button";
      notesBtn.className = `btn btn-ghost btn-sm tool-toggle ${this.sudokuNotesMode ? "is-active" : ""}`;
      notesBtn.textContent = this.sudokuNotesMode ? "وضع الملاحظات: مفعّل" : "وضع الملاحظات (مسودة)";
      notesBtn.addEventListener("click", () => {
        this.sudokuNotesMode = !this.sudokuNotesMode;
        this.renderSudokuBoard();
      });

      const eraseBtn = document.createElement("button");
      eraseBtn.type = "button";
      eraseBtn.className = "btn btn-ghost btn-sm";
      eraseBtn.textContent = "مسح الخانة";
      eraseBtn.addEventListener("click", () => this.inputSudokuValue(0));

      toolRow.append(notesBtn, eraseBtn);

      const pad = document.createElement("div");
      pad.className = `sudoku-numpad cols-${st.size}`;
      pad.style.gridTemplateColumns = `repeat(${st.size}, 1fr)`;

      for (let d = 1; d <= st.size; d++) {
        const placedCount = st.board.filter((x, idx) => x === d && !st.errorIndices.includes(idx)).length;
        const remaining = Math.max(0, st.size - placedCount);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `numpad-btn ${remaining === 0 ? "is-completed" : ""}`;
        btn.innerHTML = `<span>${d}</span><span class="numpad-rem">${remaining}</span>`;
        btn.addEventListener("click", () => this.inputSudokuValue(d));
        pad.appendChild(btn);
      }

      wrap.append(toolRow, pad);
      this.dom.subControlsMount.appendChild(wrap);
    }

    inputSudokuValue(val) {
      const st = this.state;
      if (!st || st.gameId !== "sudoku" || st.finished || st.paused) return;
      if (this.selectedSudokuCell === null) {
        this.setFeedback("اختر خلية فارغة أولاً لإدخال الرقم.", "hint");
        return;
      }
      const idx = this.selectedSudokuCell;
      if (st.givens[idx] !== 0) {
        this.setFeedback("لا يمكن تعديل الأرقام الأساسية الثابتة في اللغز.", "error");
        return;
      }

      if (val === 0) {
        st.board[idx] = 0;
        st.notes[idx] = [];
        st.errorIndices = st.errorIndices.filter((x) => x !== idx);
        this.persistCurrentGame();
        this.renderSudokuBoard();
        return;
      }

      if (val > st.size) return;

      if (this.sudokuNotesMode) {
        if (st.board[idx] !== 0) return;
        const list = st.notes[idx];
        const pos = list.indexOf(val);
        if (pos >= 0) list.splice(pos, 1);
        else list.push(val);
        this.persistCurrentGame();
        this.renderSudokuBoard();
        return;
      }

      // Normal placement with real-time logical validation
      st.moves += 1;
      st.notes[idx] = [];
      st.board[idx] = val;

      const hasConflict = !SudokuAlgo.isValidPlacement(st.board, idx, val, st.size, st.boxRows, st.boxCols);
      const matchesSolution = st.solution ? st.solution[idx] === val : !hasConflict;

      if (hasConflict || !matchesSolution) {
        if (!st.errorIndices.includes(idx)) st.errorIndices.push(idx);
        st.mistakes += 1;
        this.setFeedback(
          hasConflict
            ? `تعارض منطقي: الرقم ${val} مكرر في الصف أو العمود أو المربع!`
            : `الرقم ${val} غير صحيح لهذه الخانة (${st.mistakes}/${st.maxMistakes}).`,
          "error"
        );
        this.updateTelemetry();
        this.persistCurrentGame();
        this.renderSudokuBoard();

        if (st.mistakes >= st.maxMistakes) {
          this.finishGame(false, "وصلت إلى الحد الأقصى من الأخطاء المسموحة.");
        }
        return;
      }

      // Valid placement!
      st.errorIndices = st.errorIndices.filter((x) => x !== idx);
      this.setFeedback(`ممتاز! الرقم ${val} صحيح.`, "success");
      this.updateTelemetry();
      this.persistCurrentGame();
      this.renderSudokuBoard();

      const allFilled = st.board.every((cell, i) => cell !== 0 && !st.errorIndices.includes(i));
      if (allFilled) {
        this.finishGame(true);
      }
    }

    /* ---------------- MEMORY MATCH RENDER & INTERACTION ---------------- */
    renderMemoryBoard() {
      this.dom.boardMount.innerHTML = "";
      this.dom.subControlsMount.innerHTML = "";
      const st = this.state;
      const grid = document.createElement("div");
      grid.className = `memory-grid cols-${st.cols}`;

      st.deck.forEach((card, index) => {
        const isMatched = st.matched.includes(index);
        const isFlipped = st.flipped.includes(index);
        const isMismatch = st.mismatchPair && st.mismatchPair.includes(index);
        const isPeek = st.peekPair && st.peekPair.includes(index);
        const isHint = this.hintHighlightCells.has(index);

        const sym = MEMORY_SYMBOLS.find((s) => s.id === card.symbolId) || MEMORY_SYMBOLS[0];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "memory-card";
        if (isFlipped) btn.classList.add("is-flipped");
        if (isMatched) btn.classList.add("is-matched");
        if (isMismatch) btn.classList.add("is-mismatch");
        if (isPeek) btn.classList.add("is-peek");
        if (isHint) btn.classList.add("is-hint-target");
        btn.setAttribute("aria-label", isMatched || isFlipped ? sym.label : `بطاقة ${index + 1}`);

        btn.innerHTML = `
          <div class="memory-card-inner">
            <div class="memory-face memory-face-back"></div>
            <div class="memory-face memory-face-front">
              ${sym.svg}
              <span class="memory-card-label">${sym.label}</span>
            </div>
          </div>
        `;

        btn.addEventListener("click", () => this.flipMemoryCard(index));
        grid.appendChild(btn);
      });

      this.dom.boardMount.appendChild(grid);

      const matchedPairs = st.matched.length / 2;
      const pct = Math.round((matchedPairs / st.pairs) * 100);
      const prog = document.createElement("div");
      prog.className = "memory-progress-bar";
      prog.innerHTML = `
        <span>الأزواج المكتشفة: <strong class="mono">${matchedPairs} / ${st.pairs}</strong></span>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      `;
      this.dom.subControlsMount.appendChild(prog);
    }

    flipMemoryCard(index) {
      const st = this.state;
      if (!st || st.gameId !== "memory" || st.finished || st.paused || this.memoryLocked) return;
      if (st.matched.includes(index) || st.flipped.includes(index)) return;

      st.flipped.push(index);
      this.renderMemoryBoard();

      if (st.flipped.length < 2) {
        this.persistCurrentGame();
        return;
      }

      st.moves += 1;
      const [i1, i2] = st.flipped;
      const c1 = st.deck[i1];
      const c2 = st.deck[i2];

      if (c1.symbolId === c2.symbolId) {
        st.matched.push(i1, i2);
        st.flipped = [];
        this.setFeedback(`تطابق رائع! (${c1.label})`, "success");
        this.updateTelemetry();
        this.persistCurrentGame();
        this.renderMemoryBoard();

        if (st.matched.length === st.deck.length) {
          this.finishGame(true);
        }
      } else {
        this.memoryLocked = true;
        st.mistakes += 1;
        st.mismatchPair = [i1, i2];
        this.setFeedback(`البطاقتان غير متطابقتين (${st.mistakes}/${st.maxMistakes}).`, "error");
        this.updateTelemetry();
        this.renderMemoryBoard();

        setTimeout(() => {
          if (!this.state || this.state.gameId !== "memory") return;
          this.state.flipped = [];
          this.state.mismatchPair = null;
          this.memoryLocked = false;
          this.persistCurrentGame();
          this.renderMemoryBoard();

          if (this.state.mistakes >= this.state.maxMistakes) {
            this.finishGame(false, "نفدت المحاولات المسموحة في مطابقة الذاكرة.");
          }
        }, 720);
      }
    }

    /* ---------------- MAZE RUNNER RENDER & INTERACTION ---------------- */
    renderMazeBoard() {
      this.dom.boardMount.innerHTML = "";
      this.dom.subControlsMount.innerHTML = "";
      const st = this.state;
      const grid = document.createElement("div");
      grid.className = "maze-grid";
      grid.id = "activeMazeGrid";
      grid.style.gridTemplateColumns = `repeat(${st.size}, 1fr)`;

      const visitedSet = new Set(st.visited);
      for (let r = 0; r < st.size; r++) {
        for (let c = 0; c < st.size; c++) {
          const isWall = st.grid[r][c] === 1;
          const isPlayer = st.player[0] === r && st.player[1] === c;
          const isGoal = st.goal[0] === r && st.goal[1] === c;
          const key = `${r},${c}`;

          const cell = document.createElement("button");
          cell.type = "button";
          cell.className = `maze-cell ${isWall ? "is-wall" : "is-path"}`;
          if (!isWall && visitedSet.has(key)) cell.classList.add("is-visited");
          if (this.hintHighlightCells.has(key)) cell.classList.add("is-hint-path");
          if (isGoal) cell.classList.add("is-goal");
          cell.setAttribute("aria-label", isWall ? "جدار" : isGoal ? "نقطة النهاية" : "ممر");

          if (isPlayer) {
            const token = document.createElement("span");
            token.className = "maze-player-token";
            cell.appendChild(token);
          } else if (isGoal) {
            const goalDot = document.createElement("span");
            goalDot.className = "maze-goal-dot";
            cell.appendChild(goalDot);
          }

          cell.addEventListener("click", () => {
            const dr = r - st.player[0];
            const dc = c - st.player[1];
            if (Math.abs(dr) + Math.abs(dc) === 1) {
              this.moveMazePlayer(dr, dc);
            }
          });

          grid.appendChild(cell);
        }
      }

      this.dom.boardMount.appendChild(grid);

      // D-pad controls for touch & mouse convenience
      const dpad = document.createElement("div");
      dpad.className = "maze-dpad";
      const dirs = [
        { cls: "dpad-up", label: "▲", dr: -1, dc: 0, title: "أعلى" },
        { cls: "dpad-left", label: "◀", dr: 0, dc: -1, title: "يسار" },
        { cls: "dpad-down", label: "▼", dr: 1, dc: 0, title: "أسفل" },
        { cls: "dpad-right", label: "▶", dr: 0, dc: 1, title: "يمين" }
      ];
      dirs.forEach((d) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `dpad-btn ${d.cls}`;
        b.textContent = d.label;
        b.title = d.title;
        b.setAttribute("aria-label", d.title);
        b.addEventListener("click", () => this.moveMazePlayer(d.dr, d.dc));
        dpad.appendChild(b);
      });
      this.dom.subControlsMount.appendChild(dpad);
    }

    moveMazePlayer(dr, dc) {
      const st = this.state;
      if (!st || st.gameId !== "maze" || st.finished || st.paused) return;

      const nr = st.player[0] + dr;
      const nc = st.player[1] + dc;

      if (nr < 0 || nr >= st.size || nc < 0 || nc >= st.size || st.grid[nr][nc] === 1) {
        st.mistakes += 1;
        this.setFeedback(`اصطدمت بجدار! انتبه للممرات المفتوحة (${st.mistakes}/${st.maxMistakes}).`, "error");
        this.updateTelemetry();
        this.persistCurrentGame();
        const el = document.getElementById("activeMazeGrid");
        if (el) {
          el.classList.remove("is-bump");
          void el.offsetWidth;
          el.classList.add("is-bump");
        }
        if (st.mistakes >= st.maxMistakes) {
          this.finishGame(false, "تجاوزت الحد المسموح للاصطدام بالجدران.");
        }
        return;
      }

      st.player = [nr, nc];
      st.moves += 1;
      const key = `${nr},${nc}`;
      if (!st.visited.includes(key)) st.visited.push(key);
      this.hintHighlightCells.delete(key);

      this.updateTelemetry();
      this.persistCurrentGame();
      this.renderMazeBoard();

      if (nr === st.goal[0] && nc === st.goal[1]) {
        this.finishGame(true);
      }
    }

    /* ======================================================================
       Smart Hint System (Live Analysis Across All 3 Games)
       ====================================================================== */
    triggerSmartHint() {
      const st = this.state;
      if (!st || st.finished || st.paused || st.hintsLeft <= 0) return;

      if (this.hintTimerHandle) clearTimeout(this.hintTimerHandle);
      this.hintHighlightCells.clear();

      if (st.gameId === "sudoku") {
        // Find empty or incorrect cell with fewest logical candidates (MRV)
        let targetIdx = -1;
        let minCands = 99;
        for (let i = 0; i < st.size * st.size; i++) {
          if (st.givens[i] === 0 && st.board[i] !== st.solution[i]) {
            const cands = SudokuAlgo.getCandidates(st.board, i, st.size, st.boxRows, st.boxCols);
            if (cands.length < minCands) {
              minCands = cands.length;
              targetIdx = i;
            }
          }
        }
        if (targetIdx === -1) return;

        const r = Math.floor(targetIdx / st.size) + 1;
        const c = (targetIdx % st.size) + 1;
        const correctVal = st.solution[targetIdx];

        st.board[targetIdx] = correctVal;
        st.notes[targetIdx] = [];
        st.errorIndices = st.errorIndices.filter((x) => x !== targetIdx);
        st.hintsLeft -= 1;
        st.hintsUsed += 1;
        this.selectedSudokuCell = targetIdx;
        this.hintHighlightCells.add(targetIdx);

        this.setFeedback(`تلميح ذكي: تم كشف الرقم الصحيح (${correctVal}) في الصف ${r}، العمود ${c}.`, "hint");
        this.updateTelemetry();
        this.persistCurrentGame();
        this.renderSudokuBoard();

        this.hintTimerHandle = setTimeout(() => {
          this.hintHighlightCells.clear();
          if (this.activeGameId === "sudoku") this.renderSudokuBoard();
        }, 2000);

        if (st.board.every((val, i) => val === st.solution[i])) {
          this.finishGame(true);
        }
      } else if (st.gameId === "memory") {
        if (this.memoryLocked) return;
        st.hintsLeft -= 1;
        st.hintsUsed += 1;
        this.updateTelemetry();

        if (st.flipped.length === 1) {
          const openIdx = st.flipped[0];
          const targetSym = st.deck[openIdx].symbolId;
          const twinIdx = st.deck.findIndex((c, idx) => idx !== openIdx && !st.matched.includes(idx) && c.symbolId === targetSym);
          if (twinIdx !== -1) {
            this.hintHighlightCells.add(twinIdx);
            this.setFeedback(`تلميح ذكي: البطاقة المطابقة لـ (${st.deck[openIdx].label}) تم تمييزها باللون الذهبي!`, "hint");
            this.renderMemoryBoard();
            this.hintTimerHandle = setTimeout(() => {
              this.hintHighlightCells.clear();
              if (this.activeGameId === "memory") this.renderMemoryBoard();
            }, 1800);
          }
        } else {
          // Peek an unmatched pair cleanly for 1.2s
          const unmatched = st.deck
            .map((c, idx) => ({ idx, symbolId: c.symbolId }))
            .filter((x) => !st.matched.includes(x.idx));
          if (unmatched.length >= 2) {
            const first = unmatched[0];
            const second = unmatched.find((x) => x.idx !== first.idx && x.symbolId === first.symbolId);
            if (second) {
              this.memoryLocked = true;
              st.peekPair = [first.idx, second.idx];
              this.setFeedback(`تلميح ذكي: راقب موقعي الزوج (${st.deck[first.idx].label}) لمدة وجيزة!`, "hint");
              this.renderMemoryBoard();
              setTimeout(() => {
                if (this.state && this.state.gameId === "memory") {
                  this.state.peekPair = null;
                  this.memoryLocked = false;
                  this.persistCurrentGame();
                  this.renderMemoryBoard();
                }
              }, 1250);
            }
          }
        }
      } else if (st.gameId === "maze") {
        const path = MazeAlgo.findShortestPath(st.grid, st.player, st.goal);
        if (!path || path.length < 2) return;

        st.hintsLeft -= 1;
        st.hintsUsed += 1;
        const previewSteps = path.slice(1, 5);
        previewSteps.forEach(([r, c]) => this.hintHighlightCells.add(`${r},${c}`));

        this.setFeedback(`تلميح ذكي: تم إضاءة الخطوات المثالية التالية نحو الهدف.`, "hint");
        this.updateTelemetry();
        this.persistCurrentGame();
        this.renderMazeBoard();

        this.hintTimerHandle = setTimeout(() => {
          this.hintHighlightCells.clear();
          if (this.activeGameId === "maze") this.renderMazeBoard();
        }, 2500);
      }
    }

    /* ======================================================================
       Game Completion, Stats Update & Achievement Unlocking
       ====================================================================== */
    finishGame(won, customReason = "") {
      const st = this.state;
      if (!st || st.finished) return;
      st.finished = true;
      this.stopTimer();
      this.persistCurrentGame();

      let unlockedNow = [];
      if (won) {
        this.stats.totalCompleted += 1;
        if (st.mistakes === 0) this.stats.totalFlawless += 1;
        this.stats.currentStreak += 1;
        this.stats.bestStreak = Math.max(this.stats.bestStreak, this.stats.currentStreak);
        this.stats.gamesPlayedByType[st.gameId] = (this.stats.gamesPlayedByType[st.gameId] || 0) + 1;

        if (!this.isCustomChallenge) {
          const rec = this.stats.records[st.gameId][st.difficulty];
          rec.completed += 1;
          if (st.mistakes === 0) rec.flawless += 1;
          if (rec.bestTime === null || st.elapsed < rec.bestTime) rec.bestTime = st.elapsed;
          if (rec.fewestMoves === null || st.moves < rec.fewestMoves) rec.fewestMoves = st.moves;
        }

        this.stats.history.unshift({
          gameId: st.gameId,
          difficulty: this.isCustomChallenge ? "مخصص" : DIFF_LABELS[st.difficulty],
          elapsed: st.elapsed,
          moves: st.moves,
          mistakes: st.mistakes,
          at: Date.now()
        });
        this.stats.history = this.stats.history.slice(0, 15);

        unlockedNow = this.evaluateAchievements({
          won: true,
          gameId: st.gameId,
          difficulty: st.difficulty,
          elapsed: st.elapsed,
          mistakes: st.mistakes,
          hintsUsed: st.hintsUsed
        });
        Storage.write(STORAGE_KEYS.STATS, this.stats);
      } else {
        this.stats.currentStreak = 0;
        Storage.write(STORAGE_KEYS.STATS, this.stats);
      }

      this.showResultModal(won, customReason, unlockedNow);
    }

    evaluateAchievements(ctx = null) {
      const newlyUnlocked = [];
      ACHIEVEMENT_DEFS.forEach((def) => {
        if (!this.stats.achievements[def.id] && def.check(this.stats, ctx)) {
          this.stats.achievements[def.id] = Date.now();
          newlyUnlocked.push(def);
          this.showToast(`وسام جديد: ${def.title}`);
        }
      });
      return newlyUnlocked;
    }

    showResultModal(won, reason, unlockedNow) {
      const st = this.state;
      this.dom.resultBadgeIcon.className = `result-emblem ${won ? "" : "is-loss"}`;
      this.dom.resultBadgeIcon.innerHTML = won
        ? `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        : `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;

      this.dom.resultTitle.textContent = won ? "ممتاز! تم إتمام اللغز بنجاح" : "انتهت الجولة";
      this.dom.resultSubtitle.textContent = won
        ? `${GAME_LABELS[st.gameId]} — مستوى ${this.isCustomChallenge ? "تحدي مخصص" : DIFF_LABELS[st.difficulty]}`
        : reason;

      let efficiencyHtml = "";
      if (won && st.gameId === "maze" && st.optimalSteps) {
        const eff = Math.min(100, Math.round((st.optimalSteps / Math.max(1, st.moves)) * 100));
        efficiencyHtml = `<div class="result-stat-box"><span>كفاءة المسار</span><strong class="mono">${eff}%</strong></div>`;
      } else {
        efficiencyHtml = `<div class="result-stat-box"><span>التلميحات المستخدمة</span><strong class="mono">${st.hintsUsed}</strong></div>`;
      }

      this.dom.resultStats.innerHTML = `
        <div class="result-stat-box"><span>الزمن المستغرق</span><strong class="mono">${Utils.formatTime(st.elapsed)}</strong></div>
        <div class="result-stat-box"><span>عدد الحركات</span><strong class="mono">${st.moves}</strong></div>
        <div class="result-stat-box"><span>الأخطاء</span><strong class="mono">${st.mistakes}</strong></div>
        ${efficiencyHtml}
      `;

      if (unlockedNow.length > 0) {
        this.dom.resultNewAchievements.classList.remove("is-hidden");
        this.dom.resultNewAchievements.innerHTML = `
          <strong>أوسمة جديدة تم فتحها:</strong>
          <div>${unlockedNow.map((a) => `• ${a.title}`).join(" &nbsp; ")}</div>
        `;
      } else {
        this.dom.resultNewAchievements.classList.add("is-hidden");
      }

      this.openModal(this.dom.resultModal);
    }

    /* ======================================================================
       Keyboard Shortcuts (Sudoku & Maze + Escape)
       ====================================================================== */
    handleKeyDown(e) {
      if (e.key === "Escape") {
        [this.dom.appearanceModal, this.dom.resultModal, this.dom.scorecardModal, this.dom.confirmResetModal].forEach((m) =>
          this.closeModal(m)
        );
        return;
      }
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") return;

      if (this.activeView === "creator" && this.creatorType === "sudoku") {
        if (/^[1-9]$/.test(e.key)) {
          this.inputCreatorSudoku(Number(e.key));
        } else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") {
          this.inputCreatorSudoku(0);
        }
        return;
      }

      if (this.activeView !== "play" || !this.state || this.state.paused || this.state.finished) return;

      if (this.activeGameId === "maze") {
        const map = {
          ArrowUp: [-1, 0],
          w: [-1, 0],
          W: [-1, 0],
          ArrowDown: [1, 0],
          s: [1, 0],
          S: [1, 0],
          ArrowLeft: [0, -1],
          a: [0, -1],
          A: [0, -1],
          ArrowRight: [0, 1],
          d: [0, 1],
          D: [0, 1]
        };
        if (map[e.key]) {
          e.preventDefault();
          const [dr, dc] = map[e.key];
          this.moveMazePlayer(dr, dc);
        }
      } else if (this.activeGameId === "sudoku") {
        if (/^[1-9]$/.test(e.key)) {
          this.inputSudokuValue(Number(e.key));
        } else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") {
          this.inputSudokuValue(0);
        } else if (this.selectedSudokuCell !== null && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          const size = this.state.size;
          let r = Math.floor(this.selectedSudokuCell / size);
          let c = this.selectedSudokuCell % size;
          if (e.key === "ArrowUp") r = (r - 1 + size) % size;
          if (e.key === "ArrowDown") r = (r + 1) % size;
          if (e.key === "ArrowLeft") c = (c - 1 + size) % size;
          if (e.key === "ArrowRight") c = (c + 1) % size;
          this.selectedSudokuCell = r * size + c;
          this.renderSudokuBoard();
        }
      }
    }

    /* ======================================================================
       Custom Puzzle Creator (Maze + Sudoku + Solvability Check)
       ====================================================================== */
    initCreatorData() {
      this.resetCreatorMaze(false);
      this.resetCreatorSudoku(false);
      this.renderSavedCustomPuzzles();
    }

    bindCreatorEvents() {
      this.dom.creatorTypeBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.creatorType = btn.dataset.creatorType;
          this.dom.creatorTypeBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.creatorType === this.creatorType));
          this.dom.creatorMazePanel.classList.toggle("is-hidden", this.creatorType !== "maze");
          this.dom.creatorSudokuPanel.classList.toggle("is-hidden", this.creatorType !== "sudoku");
          this.setCreatorVerifyStatus("اضغط على «تحقق من القابلية للحل» لفحص اللغز.", "idle");
        });
      });

      this.dom.creatorMazeSizeSelect.addEventListener("change", (e) => {
        this.creatorMazeSize = Number(e.target.value);
        this.resetCreatorMaze(false);
      });

      this.dom.mazeToolBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.creatorMazeTool = btn.dataset.mazeTool;
          this.dom.mazeToolBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.mazeTool === this.creatorMazeTool));
        });
      });

      this.dom.creatorMazeClearBtn.addEventListener("click", () => this.resetCreatorMaze(false));
      this.dom.creatorMazeSeedBtn.addEventListener("click", () => this.resetCreatorMaze(true));

      this.dom.creatorSudokuSizeSelect.addEventListener("change", (e) => {
        this.creatorSudokuSize = Number(e.target.value);
        this.resetCreatorSudoku(false);
      });

      this.dom.creatorSudokuClearBtn.addEventListener("click", () => this.resetCreatorSudoku(false));
      this.dom.creatorSudokuSeedBtn.addEventListener("click", () => this.resetCreatorSudoku(true));

      this.dom.creatorVerifyBtn.addEventListener("click", () => this.verifyCustomPuzzle());
      this.dom.creatorLaunchBtn.addEventListener("click", () => this.saveAndLaunchCustomPuzzle());
    }

    setCreatorVerifyStatus(msg, state = "idle") {
      this.dom.creatorVerifyStatus.className = `verify-status verify-${state}`;
      this.dom.creatorVerifyStatus.textContent = msg;
    }

    resetCreatorMaze(useGeneratedSeed) {
      const n = this.creatorMazeSize;
      this.creatorMazeVerifiedPath = [];
      if (useGeneratedSeed) {
        const gen = MazeAlgo.generate(n, "medium");
        this.creatorMazeGridData = gen.grid;
        this.creatorMazeStart = gen.start;
        this.creatorMazeEnd = gen.goal;
      } else {
        this.creatorMazeGridData = Array.from({ length: n }, (_, r) =>
          Array.from({ length: n }, (_, c) => (r === 0 || c === 0 || r === n - 1 || c === n - 1 ? 1 : 0))
        );
        this.creatorMazeStart = [1, 1];
        this.creatorMazeEnd = [n - 2, n - 2];
      }
      this.setCreatorVerifyStatus("عدّل المتاهة ثم اضغط «تحقق من القابلية للحل».", "idle");
      this.renderCreatorMaze();
    }

    applyCreatorMazeTool(r, c) {
      const n = this.creatorMazeSize;
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      this.creatorMazeVerifiedPath = [];
      const isStart = r === this.creatorMazeStart[0] && c === this.creatorMazeStart[1];
      const isEnd = r === this.creatorMazeEnd[0] && c === this.creatorMazeEnd[1];

      if (this.creatorMazeTool === "start") {
        if (isEnd) return;
        this.creatorMazeGridData[r][c] = 0;
        this.creatorMazeStart = [r, c];
      } else if (this.creatorMazeTool === "end") {
        if (isStart) return;
        this.creatorMazeGridData[r][c] = 0;
        this.creatorMazeEnd = [r, c];
      } else if (this.creatorMazeTool === "wall") {
        if (isStart || isEnd) return;
        this.creatorMazeGridData[r][c] = 1;
      } else if (this.creatorMazeTool === "path") {
        this.creatorMazeGridData[r][c] = 0;
      }
      this.renderCreatorMaze();
    }

    renderCreatorMaze() {
      const n = this.creatorMazeSize;
      const mount = this.dom.creatorMazeGrid;
      mount.innerHTML = "";

      const grid = document.createElement("div");
      grid.className = "creator-maze-grid";
      grid.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
      const pathSet = new Set(this.creatorMazeVerifiedPath.map(([r, c]) => `${r},${c}`));

      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const isStart = r === this.creatorMazeStart[0] && c === this.creatorMazeStart[1];
          const isEnd = r === this.creatorMazeEnd[0] && c === this.creatorMazeEnd[1];
          const isWall = this.creatorMazeGridData[r][c] === 1;

          const cell = document.createElement("button");
          cell.type = "button";
          cell.className = "creator-maze-cell";
          if (isStart) {
            cell.classList.add("is-start");
            cell.textContent = "ب";
          } else if (isEnd) {
            cell.classList.add("is-end");
            cell.textContent = "ن";
          } else if (isWall) {
            cell.classList.add("is-wall");
          } else if (pathSet.has(`${r},${c}`)) {
            cell.classList.add("is-verified-path");
          }

          cell.addEventListener("mousedown", (e) => {
            e.preventDefault();
            this.creatorMazeDrawing = true;
            this.applyCreatorMazeTool(r, c);
          });
          cell.addEventListener("mouseenter", () => {
            if (this.creatorMazeDrawing && (this.creatorMazeTool === "wall" || this.creatorMazeTool === "path")) {
              this.applyCreatorMazeTool(r, c);
            }
          });
          grid.appendChild(cell);
        }
      }
      mount.appendChild(grid);
    }

    resetCreatorSudoku(useSeed) {
      const size = this.creatorSudokuSize;
      if (useSeed) {
        const gen = SudokuAlgo.generate(size === 6 ? "easy" : "medium");
        this.creatorSudokuBoard = [...gen.givens];
      } else {
        this.creatorSudokuBoard = new Array(size * size).fill(0);
      }
      this.creatorSudokuSelected = 0;
      this.setCreatorVerifyStatus("أدخل المعطيات ثم اضغط «تحقق من القابلية للحل».", "idle");
      this.renderCreatorSudoku();
    }

    inputCreatorSudoku(val) {
      const size = this.creatorSudokuSize;
      if (val > size) return;
      const idx = this.creatorSudokuSelected;
      if (idx === null || idx < 0 || idx >= size * size) return;

      const { boxRows, boxCols } = SudokuAlgo.specs(size);
      if (val !== 0 && !SudokuAlgo.isValidPlacement(this.creatorSudokuBoard, idx, val, size, boxRows, boxCols)) {
        this.setCreatorVerifyStatus(`لا يمكن وضع الرقم ${val} هنا لتعارضه مع الصف أو العمود أو المربع.`, "bad");
        return;
      }
      this.creatorSudokuBoard[idx] = val;
      this.setCreatorVerifyStatus("تم تحديث اللوحة — تحقق من القابلية للحل قبل البدء.", "idle");
      this.renderCreatorSudoku();
    }

    renderCreatorSudoku() {
      const size = this.creatorSudokuSize;
      const { boxRows, boxCols } = SudokuAlgo.specs(size);
      this.dom.creatorSudokuGrid.innerHTML = "";
      this.dom.creatorSudokuPad.innerHTML = "";

      const grid = document.createElement("div");
      grid.className = "sudoku-grid";
      grid.style.gridTemplateColumns = `repeat(${size}, 1fr)`;

      for (let i = 0; i < size * size; i++) {
        const r = Math.floor(i / size);
        const c = i % size;
        const val = this.creatorSudokuBoard[i];
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "sudoku-cell";
        if (val !== 0) cell.classList.add("is-given");
        if (i === this.creatorSudokuSelected) cell.classList.add("is-selected");
        if ((c + 1) % boxCols === 0 && c < size - 1) cell.classList.add("box-right");
        if ((r + 1) % boxRows === 0 && r < size - 1) cell.classList.add("box-bottom");
        cell.textContent = val ? String(val) : "";
        cell.addEventListener("click", () => {
          this.creatorSudokuSelected = i;
          this.renderCreatorSudoku();
        });
        grid.appendChild(cell);
      }
      this.dom.creatorSudokuGrid.appendChild(grid);

      const pad = document.createElement("div");
      pad.className = "sudoku-numpad";
      pad.style.width = "min(100%, 440px)";
      pad.style.gridTemplateColumns = `repeat(${size + 1}, 1fr)`;

      for (let d = 1; d <= size; d++) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "numpad-btn";
        b.textContent = String(d);
        b.addEventListener("click", () => this.inputCreatorSudoku(d));
        pad.appendChild(b);
      }
      const clr = document.createElement("button");
      clr.type = "button";
      clr.className = "numpad-btn";
      clr.textContent = "×";
      clr.title = "مسح الخانة";
      clr.addEventListener("click", () => this.inputCreatorSudoku(0));
      pad.appendChild(clr);

      this.dom.creatorSudokuPad.appendChild(pad);
    }

    verifyCustomPuzzle() {
      if (this.creatorType === "maze") {
        const path = MazeAlgo.findShortestPath(this.creatorMazeGridData, this.creatorMazeStart, this.creatorMazeEnd);
        if (!path) {
          this.creatorMazeVerifiedPath = [];
          this.renderCreatorMaze();
          this.setCreatorVerifyStatus("غير قابلة للحل: لا يوجد مسار مفتوح بين نقطة البداية ونقطة النهاية.", "bad");
          return { ok: false };
        }
        this.creatorMazeVerifiedPath = path;
        this.renderCreatorMaze();
        this.setCreatorVerifyStatus(`قابلة للحل! طول أقصر مسار: ${path.length - 1} خطوة.`, "ok");
        return { ok: true, optimalSteps: path.length - 1 };
      }

      // Sudoku programmatic solvability check
      const size = this.creatorSudokuSize;
      const { boxRows, boxCols } = SudokuAlgo.specs(size);
      const givensCount = this.creatorSudokuBoard.filter((x) => x !== 0).length;

      if (givensCount < (size === 6 ? 8 : 17)) {
        this.setCreatorVerifyStatus(`أدخل معطيات كافية أولاً (${givensCount} خانات حالياً، الحد الأدنى الموصى به ${size === 6 ? 8 : 17}).`, "bad");
        return { ok: false };
      }
      if (SudokuAlgo.hasInitialConflicts(this.creatorSudokuBoard, size, boxRows, boxCols)) {
        this.setCreatorVerifyStatus("يوجد تعارض منطقي في المعطيات المدخلة!", "bad");
        return { ok: false };
      }

      const capture = { solution: null, randomize: false };
      const solCount = SudokuAlgo.solveCount([...this.creatorSudokuBoard], size, boxRows, boxCols, 2, capture);

      if (solCount === 0) {
        this.setCreatorVerifyStatus("هذه اللوحة غير قابلة للحل منطقياً.", "bad");
        return { ok: false };
      }
      if (solCount === 1) {
        this.setCreatorVerifyStatus("ممتاز! اللوحة صالحة ولها حل فريد واحد.", "ok");
        return { ok: true, solution: capture.solution, unique: true };
      }
      this.setCreatorVerifyStatus("اللوحة قابلة للحل (يوجد أكثر من حل محتمل لقلة المعطيات، يمكنك تحدي أصدقائك بها).", "warn");
      return { ok: true, solution: capture.solution, unique: false };
    }

    saveAndLaunchCustomPuzzle() {
      const check = this.verifyCustomPuzzle();
      if (!check.ok) return;

      const defaultName =
        this.creatorType === "maze"
          ? `متاهة مخصصة #${this.customPuzzles.length + 1}`
          : `سودوكو مخصصة #${this.customPuzzles.length + 1}`;
      const name = this.dom.creatorPuzzleNameInput.value.trim() || defaultName;

      const entry =
        this.creatorType === "maze"
          ? {
              id: Utils.uid(),
              type: "maze",
              name,
              size: this.creatorMazeSize,
              grid: Utils.clone(this.creatorMazeGridData),
              start: [...this.creatorMazeStart],
              goal: [...this.creatorMazeEnd],
              optimalSteps: check.optimalSteps,
              createdAt: Date.now()
            }
          : {
              id: Utils.uid(),
              type: "sudoku",
              name,
              size: this.creatorSudokuSize,
              givens: [...this.creatorSudokuBoard],
              solution: check.solution,
              createdAt: Date.now()
            };

      this.customPuzzles.unshift(entry);
      this.customPuzzles = this.customPuzzles.slice(0, 20);
      Storage.write(STORAGE_KEYS.CUSTOM, this.customPuzzles);

      this.stats.customCreatedCount += 1;
      this.evaluateAchievements();
      Storage.write(STORAGE_KEYS.STATS, this.stats);

      this.dom.creatorPuzzleNameInput.value = "";
      this.renderSavedCustomPuzzles();
      this.launchCustomPuzzle(entry);
    }

    launchCustomPuzzle(entry) {
      this.isCustomChallenge = true;
      this.customMeta = Utils.clone(entry);
      this.switchView("play");

      this.activeGameId = entry.type;
      this.selectedSudokuCell = null;
      this.sudokuNotesMode = false;
      this.hintHighlightCells.clear();

      if (entry.type === "maze") {
        this.state = {
          gameId: "maze",
          difficulty: "medium",
          size: entry.size,
          grid: Utils.clone(entry.grid),
          player: [...entry.start],
          goal: [...entry.goal],
          visited: [`${entry.start[0]},${entry.start[1]}`],
          optimalSteps: entry.optimalSteps,
          elapsed: 0,
          moves: 0,
          mistakes: 0,
          maxMistakes: 6,
          hintsLeft: 3,
          hintsUsed: 0,
          paused: false,
          finished: false
        };
      } else {
        const { boxRows, boxCols } = SudokuAlgo.specs(entry.size);
        this.state = {
          gameId: "sudoku",
          difficulty: entry.size === 6 ? "easy" : "medium",
          size: entry.size,
          boxRows,
          boxCols,
          givens: [...entry.givens],
          board: [...entry.givens],
          solution: [...entry.solution],
          notes: Array.from({ length: entry.size * entry.size }, () => []),
          errorIndices: [],
          elapsed: 0,
          moves: 0,
          mistakes: 0,
          maxMistakes: 5,
          hintsLeft: 3,
          hintsUsed: 0,
          paused: false,
          finished: false
        };
      }

      this.setFeedback(`بدأ تحدي الصديق: «${entry.name}»!`, "success");
      this.afterStateReady();
    }

    renderSavedCustomPuzzles() {
      const mount = this.dom.savedCustomPuzzlesList;
      mount.innerHTML = "";
      if (this.customPuzzles.length === 0) {
        mount.innerHTML = `<div class="empty-state-note">لا توجد ألغاز مخصصة محفوظة بعد.</div>`;
        return;
      }

      this.customPuzzles.forEach((p) => {
        const row = document.createElement("div");
        row.className = "saved-puzzle-item";
        row.innerHTML = `
          <div class="saved-puzzle-meta">
            <strong>${Utils.escapeHtml(p.name)}</strong>
            <small>${p.type === "maze" ? "متاهة" : "سودوكو"} ${p.size}×${p.size}</small>
          </div>
          <div class="saved-puzzle-actions"></div>
        `;
        const actions = row.querySelector(".saved-puzzle-actions");
        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "btn btn-secondary btn-sm";
        playBtn.textContent = "تحدّي";
        playBtn.addEventListener("click", () => this.launchCustomPuzzle(p));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-ghost btn-sm";
        delBtn.textContent = "حذف";
        delBtn.addEventListener("click", () => {
          this.customPuzzles = this.customPuzzles.filter((item) => item.id !== p.id);
          Storage.write(STORAGE_KEYS.CUSTOM, this.customPuzzles);
          this.renderSavedCustomPuzzles();
        });

        actions.append(playBtn, delBtn);
        mount.appendChild(row);
      });
    }

    /* ======================================================================
       Stats, Achievements & Scorecard Export
       ====================================================================== */
    renderStatsView() {
      const unlockedCount = Object.keys(this.stats.achievements).length;
      this.dom.kpiTotalCompleted.textContent = String(this.stats.totalCompleted);
      this.dom.kpiTotalFlawless.textContent = String(this.stats.totalFlawless);
      this.dom.kpiBestStreak.textContent = String(this.stats.bestStreak);
      this.dom.kpiBadgesUnlocked.textContent = `${unlockedCount} / ${ACHIEVEMENT_DEFS.length}`;

      // Records Grid
      this.dom.recordsGridMount.innerHTML = "";
      ["sudoku", "memory", "maze"].forEach((gId) => {
        const card = document.createElement("div");
        card.className = "record-card";
        card.innerHTML = `<h3 class="record-card-title">${GAME_LABELS[gId]}</h3>`;

        ["easy", "medium", "hard"].forEach((diff) => {
          const rec = this.stats.records[gId][diff];
          const row = document.createElement("div");
          row.className = "record-row";
          row.innerHTML = `
            <strong>${DIFF_LABELS[diff]}</strong>
            <span class="record-metrics mono">
              <span>مكتمل: ${rec.completed}</span>
              <span>أسرع وقت: ${rec.bestTime !== null ? Utils.formatTime(rec.bestTime) : "—"}</span>
            </span>
          `;
          card.appendChild(row);
        });
        this.dom.recordsGridMount.appendChild(card);
      });

      // Achievements Grid
      this.dom.achievementsGridMount.innerHTML = "";
      ACHIEVEMENT_DEFS.forEach((def) => {
        const unlockedAt = this.stats.achievements[def.id];
        const card = document.createElement("div");
        card.className = `achievement-card ${unlockedAt ? "is-unlocked" : ""}`;
        card.innerHTML = `
          <div class="achievement-icon">${def.icon}</div>
          <div class="achievement-info">
            <h3>${def.title}</h3>
            <p>${def.desc}</p>
            ${unlockedAt ? `<span class="achievement-date">مفتوح • ${Utils.formatDate(unlockedAt)}</span>` : ""}
          </div>
        `;
        this.dom.achievementsGridMount.appendChild(card);
      });

      // Recent History
      this.dom.recentHistoryMount.innerHTML = "";
      if (this.stats.history.length === 0) {
        this.dom.recentHistoryMount.innerHTML = `<div class="empty-state-note">لم تكمل أي جولة بعد — ابدأ أول لغز الآن!</div>`;
        return;
      }

      this.stats.history.forEach((item) => {
        const row = document.createElement("div");
        row.className = "history-row";
        row.innerHTML = `
          <div><strong>${GAME_LABELS[item.gameId]}</strong> • <span>${item.difficulty}</span></div>
          <div class="history-meta mono">
            <span>الوقت: ${Utils.formatTime(item.elapsed)}</span>
            <span>الحركات: ${item.moves}</span>
            <span>الأخطاء: ${item.mistakes}</span>
          </div>
        `;
        this.dom.recentHistoryMount.appendChild(row);
      });
    }

    openScorecard() {
      this.renderScorecardContent();
      this.openModal(this.dom.scorecardModal);
    }

    renderScorecardContent() {
      const name = this.prefs.playerName || "لاعب PuzzleCraft";
      const unlocked = ACHIEVEMENT_DEFS.filter((d) => this.stats.achievements[d.id]).map((d) => d.title);

      const rowsHtml = ["sudoku", "memory", "maze"]
        .map((gId) => {
          const r = this.stats.records[gId];
          const bestAny = [r.easy.bestTime, r.medium.bestTime, r.hard.bestTime].filter((t) => t !== null);
          const fastest = bestAny.length ? Utils.formatTime(Math.min(...bestAny)) : "—";
          const sumDone = r.easy.completed + r.medium.completed + r.hard.completed;
          const sumFlawless = r.easy.flawless + r.medium.flawless + r.hard.flawless;
          return `
            <tr>
              <td>${GAME_LABELS[gId]}</td>
              <td class="mono">${sumDone}</td>
              <td class="mono">${fastest}</td>
              <td class="mono">${sumFlawless}</td>
            </tr>
          `;
        })
        .join("");

      this.dom.printableScorecard.innerHTML = `
        <div class="sc-header">
          <div>
            <h3>بطاقة أداء PuzzleCraft الرسمية</h3>
            <small>اللاعب: <strong>${Utils.escapeHtml(name)}</strong></small>
          </div>
          <small class="mono">${Utils.formatDate(Date.now())}</small>
        </div>
        <div class="sc-summary-row">
          <div class="sc-box"><span>الألغاز المكتملة</span><strong class="mono">${this.stats.totalCompleted}</strong></div>
          <div class="sc-box"><span>انتصارات بلا أخطاء</span><strong class="mono">${this.stats.totalFlawless}</strong></div>
          <div class="sc-box"><span>الأوسمة</span><strong class="mono">${unlocked.length}/${ACHIEVEMENT_DEFS.length}</strong></div>
        </div>
        <table class="sc-table">
          <thead>
            <tr>
              <th>اللعبة</th>
              <th>المكتمل</th>
              <th>أسرع وقت</th>
              <th>بلا أخطاء</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="sc-badges-line">
          <strong>الأوسمة المكتسبة:</strong> ${unlocked.length ? unlocked.join("، ") : "لا توجد أوسمة مفتوحة بعد"}
        </div>
      `;
    }

    async copyScorecardText() {
      const name = this.prefs.playerName || "لاعب PuzzleCraft";
      const unlocked = ACHIEVEMENT_DEFS.filter((d) => this.stats.achievements[d.id]).map((d) => d.title);
      const lines = [
        `=== بطاقة نتيجة PuzzleCraft ===`,
        `اللاعب: ${name}`,
        `التاريخ: ${Utils.formatDate(Date.now())}`,
        `الألغاز المكتملة: ${this.stats.totalCompleted}`,
        `انتصارات بلا أخطاء: ${this.stats.totalFlawless}`,
        `أطول سلسلة انتصارات: ${this.stats.bestStreak}`,
        `الأوسمة (${unlocked.length}/${ACHIEVEMENT_DEFS.length}): ${unlocked.length ? unlocked.join("، ") : "لا يوجد بعد"}`
      ];
      ["sudoku", "memory", "maze"].forEach((gId) => {
        const r = this.stats.records[gId];
        const total = r.easy.completed + r.medium.completed + r.hard.completed;
        const bestAny = [r.easy.bestTime, r.medium.bestTime, r.hard.bestTime].filter((t) => t !== null);
        const fastest = bestAny.length ? Utils.formatTime(Math.min(...bestAny)) : "—";
        lines.push(`- ${GAME_LABELS[gId]}: مكتمل (${total}) | أسرع وقت (${fastest})`);
      });

      const text = lines.join("\n");
      try {
        await navigator.clipboard.writeText(text);
        this.showToast("تم نسخ بطاقة النتيجة إلى الحافظة بنجاح.");
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        this.showToast("تم نسخ بطاقة النتيجة.");
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    window.PuzzleCraft = new PuzzleCraftApp();
  });
})();
