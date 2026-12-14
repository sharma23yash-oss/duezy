const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })
const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
})

export const formatPaise = (paise: number) => rupees.format(paise / 100)
export const formatDate = (isoDate: string) => date.format(new Date(`${isoDate}T00:00:00Z`))
export const formatIst = (timestamp: string) => `${dateTime.format(new Date(timestamp))} IST`

// Today in India as YYYY-MM-DD, whatever the server's own time zone is.
const isoDay = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'Asia/Kolkata' })
export const todayIst = () => isoDay.format(new Date())
