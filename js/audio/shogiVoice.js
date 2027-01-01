'use strict';

/**
 * 幽玄将棋 — Japanese Shogi Voice Reader (Web Speech API, 0 KB offline-ready).
 * Reads moves cleanly in natural Japanese shogi pronunciation (e.g. "ななろく ふ", "どう ぎん",
 * "ごーごー かくうち", "おうて！", "たいきょく かいし", and 5-4-3-2-1 byoyomi countdown).
 */
window.ShogiVoice = (function () {
  let enabled = true;
  let jaVoice = null;
  let unlocked = false;

  try {
    const saved = JSON.parse(localStorage.getItem('yugen_audio_voice') || '{}');
    if (typeof saved.enabled === 'boolean') enabled = saved.enabled;
  } catch (_) {}

  function saveSettings() {
    try {
      localStorage.setItem('yugen_audio_voice', JSON.stringify({ enabled }));
    } catch (_) {}
  }

  const FILE_READ = {
    '1': 'いち', '2': 'に', '3': 'さん', '4': 'よん', '5': 'ごー',
    '6': 'ろく', '7': 'なな', '8': 'はち', '9': 'きゅう',
    '１': 'いち', '２': 'に', '３': 'さん', '４': 'よん', '５': 'ごー',
    '６': 'ろく', '７': 'なな', '８': 'はち', '９': 'きゅう'
  };

  const RANK_READ = {
    '一': 'いち', '二': 'に', '三': 'さん', '四': 'よん', '五': 'ご',
    '六': 'ろく', '七': 'なな', '八': 'はち', '九': 'きゅう'
  };

  const PIECE_READ = {
    P: 'ふ', L: 'きょう', N: 'けい', S: 'ぎん', G: 'きん', B: 'かく', R: 'ひしゃ', K: 'ぎょく',
    '+P': 'ときん', '+L': 'なりきょう', '+N': 'なりけい', '+S': 'なりぎん', '+B': 'うま', '+R': 'りゅう'
  };

  const COUNTDOWN_READ = {
    10: 'じゅう', 9: 'きゅう', 8: 'はち', 7: 'なな', 6: 'ろく',
    5: 'ご', 4: 'よん', 3: 'さん', 2: 'に', 1: 'いち'
  };

  function pickJapaneseVoice() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return null;
    // Prefer natural high-quality Japanese voices (Kyoko, Nanami, Haruka, Google 日本語, etc.)
    const jaList = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('ja'));
    if (jaList.length === 0) return null;
    const preferred = jaList.find((v) => /nanami|kyoko|ayumi|haruka|o-ren|google/i.test(v.name));
    jaVoice = preferred || jaList[0];
    return jaVoice;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    pickJapaneseVoice();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', pickJapaneseVoice);
    } else {
      window.speechSynthesis.onvoiceschanged = pickJapaneseVoice;
    }
  }

  function unlock() {
    if (unlocked || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    unlocked = true;
    pickJapaneseVoice();
  }

  ['pointerdown', 'touchstart', 'keydown'].forEach((evName) => {
    window.addEventListener(evName, unlock, { once: true, passive: true });
  });

  function speak(text, opts) {
    if (!enabled || !text) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const o = opts || {};
    try {
      const ss = window.speechSynthesis;
      if (o.interrupt !== false) ss.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'ja-JP';
      const v = jaVoice || pickJapaneseVoice();
      if (v) utt.voice = v;
      utt.rate = o.rate || 1.15;
      utt.pitch = o.pitch || 1.02;
      utt.volume = typeof o.volume === 'number' ? o.volume : 0.95;
      ss.speak(utt);
    } catch (_) {}
  }

  /**
   * Convert a shogi move (state before + move object) into crisp natural Japanese reading!
   */
  function formatMoveSpeech(stateBefore, mv, isCheck) {
    if (!stateBefore || !mv) return '';
    const fIdx = mv.to % 9;
    const rIdx = (mv.to / 9) | 0;
    const fileStr = FILE_READ[String(fIdx + 1)] || '';
    const rankStr = ['いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'][rIdx] || '';

    const isSame = Boolean(stateBefore.lastMove && stateBefore.lastMove.to === mv.to);
    const destSpeech = isSame ? 'どう、' : `${fileStr}${rankStr}、`;

    let pieceSpeech = '';
    if (mv.drop) {
      pieceSpeech = (PIECE_READ[mv.drop] || '') + 'うち';
    } else {
      const p = stateBefore.board[mv.from];
      if (p) {
        const key = (p.promoted ? '+' : '') + p.type;
        pieceSpeech = PIECE_READ[key] || '';
        if (mv.promote) pieceSpeech += 'なり';
      }
    }

    const base = `${destSpeech}${pieceSpeech}`;
    return isCheck ? `${base}。おうて！` : base;
  }

  function speakMove(stateBefore, mv, isCheck) {
    const txt = formatMoveSpeech(stateBefore, mv, isCheck);
    if (txt) speak(txt, { rate: 1.18, pitch: isCheck ? 1.12 : 1.02 });
  }

  function speakEvent(kind) {
    if (!enabled) return;
    const map = {
      start: 'たいきょく かいし。おねがいします',
      check: 'おうて！',
      checkmate: 'つみ！ありがとうございました',
      win: 'しょうり！ありがとうございました',
      lose: 'まけました。ありがとうございました',
      timeout: 'じかんぎれ！',
      resign: 'とうりょう。ありがとうございました'
    };
    const txt = map[kind];
    if (txt) speak(txt, { rate: 1.08, pitch: kind === 'check' ? 1.15 : 1.0 });
  }

  function speakCountdown(sec) {
    const txt = COUNTDOWN_READ[sec];
    if (txt) speak(txt, { rate: 1.25, pitch: sec <= 3 ? 1.15 : 1.02 });
  }

  function stop() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  function setEnabled(v) {
    enabled = Boolean(v);
    if (!enabled) stop();
    saveSettings();
  }

  function isEnabled() { return enabled; }

  return {
    unlock,
    speak,
    speakMove,
    speakEvent,
    speakCountdown,
    stop,
    setEnabled,
    isEnabled
  };
})();
