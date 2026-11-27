// Devvit Journeys instrumentation. Every beat fires an event from day one;
// on Reddit this forwards to the Devvit analytics endpoint via the server.

export type JourneyEvent =
  | 'machine_inspect'
  | 'intercept_open'
  | 'crib_misdrop'
  | 'crib_locked'
  | 'menu_closed'
  | 'turnover_pick'
  | 'machine_run_done'
  | 'cable_placed'
  | 'cable_removed'
  | 'intercept_broken'
  | 'intercept_lost'
  | 'coded_comment_open'
  | 'clue_earned'
  | 'interrogation_done'
  | 'help_used';

export function track(event: JourneyEvent, data: Record<string, unknown> = {}) {
  if (import.meta.env.DEV) console.debug('[journey]', event, data);
  // TODO(devvit): POST /api/journey { event, data }
}
