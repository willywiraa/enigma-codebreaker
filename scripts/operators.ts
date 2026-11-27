// The radio operators whose habits give away each intercept's crib.
// Shared by the puzzle generators.
import type { Operator } from '../src/shared/puzzle';

export const KESTREL: Operator = { callSign: 'KESTREL', habit: 'Never misses the weather report.', crib: 'WEATHER REPORT' };
export const HERON: Operator = { callSign: 'HERON', habit: 'Always has nothing to report.', crib: 'NOTHING TO REPORT' };
export const OSPREY: Operator = { callSign: 'OSPREY', habit: 'Always addresses all stations.', crib: 'ALL STATIONS' };
export const PLOVER: Operator = { callSign: 'PLOVER', habit: 'Always signs off the same way.', crib: 'END OF MESSAGE' };
export const CURLEW: Operator = { callSign: 'CURLEW', habit: 'Files a position report every watch.', crib: 'POSITION REPORT' };
export const MERLIN: Operator = { callSign: 'MERLIN', habit: 'Only ever writes to the commander.', crib: 'TO THE COMMANDER' };
export const WREN: Operator = { callSign: 'WREN', habit: 'Never sees anything on patrol.', crib: 'NO ENEMY CONTACT' };
export const RAVEN: Operator = { callSign: 'RAVEN', habit: 'Is always waiting to be told.', crib: 'AWAITING ORDERS' };
export const FALCON: Operator = { callSign: 'FALCON', habit: 'Says all is well, whatever happens.', crib: 'SITUATION NORMAL' };
export const GANNET: Operator = { callSign: 'GANNET', habit: 'Confirms every signal he gets.', crib: 'MESSAGE RECEIVED' };
export const SWIFT: Operator = { callSign: 'SWIFT', habit: 'Logs the same patrol every watch.', crib: 'ROUTINE PATROL' };
export const LAPWING: Operator = { callSign: 'LAPWING', habit: 'Counts every ship he sees.', crib: 'SHIPS SIGHTED' };
