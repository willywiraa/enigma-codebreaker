// Devvit Journeys instrumentation. Every beat fires an event from day one;
// on Reddit this forwards to the Devvit analytics endpoint via the server.

export type JourneyEvent =
  | 'machine_inspect'
  | 'creature'
  | 'machine_operate'
  | 'intercept_open'
  | 'crib_misdrop'
  | 'crib_ruled_out'
  | 'crib_locked'
  | 'menu_closed'
  | 'turnover_install'
  | 'turnover_test'
  | 'turnover_pick'
  | 'machine_run_done'
  | 'cable_placed'
  | 'cable_removed'
  | 'intercept_broken'
  | 'intercept_lost'
  | 'coded_comment_open'
  | 'result_shared'
  | 'help_used'
  | 'part2_open'
  | 'part2_print'
  | 'part2_retry'
  | 'tutorial_start'
  | 'tutorial_skip'
  | 'tutorial_done'
  | 'restart';

export function track(event: JourneyEvent, data: Record<string, unknown> = {}) {
  if (import.meta.env.DEV) console.debug('[journey]', event, data);
  // TODO(devvit): POST /api/journey { event, data }
}
