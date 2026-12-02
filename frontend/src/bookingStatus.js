export function getBookingGroup(booking, now) {
  if (booking.status === "cancelled") return "cancelled";
  if (now < Date.parse(booking.startsAt)) return "upcoming";
  if (now < Date.parse(booking.endsAt)) return "ongoing";
  return "past";
}
