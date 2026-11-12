import type { CDPSession } from '@playwright/test';
export async function touchSwipe(
  cdp: CDPSession,
  from: number,
  to: number,
  y: number,
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from, y }],
  });
  for (let i = 1; i <= 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 16));
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from + ((to - from) * i) / 10, y }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}
