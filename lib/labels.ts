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
