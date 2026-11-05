// 「画面を消さない」（Screen Wake Lock）。端末ごとの設定として localStorage に覚える（docs/design.md 5.2.2）
const KEY = 'baby-portal:wake-lock';

export function createWakeLock() {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  let enabled = $state(false);
  let sentinel: WakeLockSentinel | null = null;

  async function acquire() {
    if (!supported || !enabled || document.visibilityState !== 'visible' || sentinel) return;
    try {
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => (sentinel = null));
    } catch {
      sentinel = null; // 省電力モードなどで断られたときは何もしない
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
    async set(value: boolean) {
      enabled = value;
      save();
      if (value) await acquire();
      else await sentinel?.release();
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
        void sentinel?.release();
      };
    },
  };
}
