/** Shared by the shell UI (CSS) and the main process (Slack view bounds). Keep in sync. */
export const WORKSPACE_RAIL_W = 72
export const ACCOUNT_RAIL_W = 68
export const BANNER_H = 36
export const FRAME_W = 3

export function slackViewBounds(contentWidth: number, contentHeight: number) {
  const x = WORKSPACE_RAIL_W + ACCOUNT_RAIL_W + FRAME_W
  const y = BANNER_H
  return {
    x,
    y,
    width: Math.max(0, contentWidth - x - FRAME_W),
    height: Math.max(0, contentHeight - y - FRAME_W)
  }
}
