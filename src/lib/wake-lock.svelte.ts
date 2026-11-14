// 「画面を消さない」（Screen Wake Lock）。端末ごとの設定として localStorage に覚える（docs/design.md 5.2.2）
const KEY = 'baby-portal:wake-lock';
// iOS の WebKit は操作の直後でないと取らせないので、断られたら次に触れたときに取り直す
const GESTURES = ['pointerdown', 'keydown'] as const;

export function createWakeLock() {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  let enabled = $state(false);
  let active = $state(false);
  let sentinel: WakeLockSentinel | null = null;
  let requesting = false;
  let waiting = false;

  const onGesture = () => void acquire();

  function waitForGesture(on: boolean) {
    if (waiting === on) return;
    waiting = on;
    for (const type of GESTURES) {
      if (on) document.addEventListener(type, onGesture, { capture: true, passive: true });
      else document.removeEventListener(type, onGesture, { capture: true });
    }
  }

  async function acquire() {
    if (!supported || !enabled || document.visibilityState !== 'visible' || sentinel || requesting) return;
    requesting = true;
    try {
      const s = await navigator.wakeLock.request('screen');
      if (!enabled) {
        void s.release(); // 取っているあいだに OFF にされた
        return;
      }
      sentinel = s;
      active = true;
      waitForGesture(false);
      s.addEventListener('release', () => {
        if (sentinel !== s) return;
        sentinel = null;
        active = false;
      });
    } catch {
      waitForGesture(true); // 操作の直後でない・省電力モードなどで断られた
    } finally {
      requesting = false;
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, enabled ? '1' : '0');
    } catch {
      // 保存できなくても動作は続ける
    }
  }

  return {
    supported,
    get enabled() {
      return enabled;
    },
    // 設定は ON だが取れていない（画面に触れると取り直す）
    get pending() {
      return enabled && !active;
    },
    async set(value: boolean) {
      enabled = value;
      save();
      if (value) await acquire();
      else {
        waitForGesture(false);
        await sentinel?.release();
      }
    },
    // onMount から呼ぶ。後片付けの関数を返す
    start() {
      try {
        enabled = localStorage.getItem(KEY) === '1';
      } catch {
        enabled = false;
      }
      const onVisible = () => void acquire();
      document.addEventListener('visibilitychange', onVisible);
      void acquire();
      return () => {
        document.removeEventListener('visibilitychange', onVisible);
        waitForGesture(false);
        void sentinel?.release();
      };
    },
  };
}
