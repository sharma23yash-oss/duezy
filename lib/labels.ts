export const STATUS = { active: 'Active', paused: 'Paused', closed: 'Closed' }
export const CHANNEL = { call: 'Call', sms: 'SMS', whatsapp: 'WhatsApp', visit: 'Visit' }
export const OUTCOME = {
  pending: 'Not recorded yet',
  no_answer: 'No answer',
  spoke: 'Spoke',
  promised_to_pay: 'Promised to pay',
  disputed: 'Borrower disputes the loan',
  wrong_number: 'Wrong number',
}
export const DISPUTE_REASON = {
  did_not_happen: 'Did not happen',
  too_frequent: 'Too frequent',
  abusive: 'Abusive',
  wrong_details: 'Wrong details',
  other: 'Other',
}
export const DISPUTE_STATUS = { open: 'Waiting for lender', replied: 'Lender replied', resolved: 'Resolved' }
// The same reasons as above, worded for a promise to pay.
export const PROMISE_DISPUTE_REASON = {
  did_not_happen: 'I did not promise this',
  wrong_details: 'Wrong date or amount',
  other: 'Other',
}
export const PROMISE_STATE = {
  today: 'Due today',
  upcoming: 'Upcoming',
  to_confirm: 'To confirm',
  kept: 'Kept',
  partly_kept: 'Partly kept',
  broken: 'Broken',
}
