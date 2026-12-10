const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const calendarDate = value => Date.parse(dateFormat.format(new Date(value)));
export const dayOfPlan = (time, start) => time && start ? Math.max(1, Math.round((calendarDate(time) - calendarDate(start)) / 86400000) + 1) : 1;

export function publicPlan(trip) {
  const start = trip.start_time || trip.trip_date;
  return {
    name: trip.name, destination: trip.destination, startDate: start?.toISOString() || null, endDate: trip.end_time?.toISOString() || null,
    totalDays: trip.total_days || dayOfPlan(trip.end_time, start),
    travelerCount: trip.traveler_count, transportMode: trip.transport_mode, preferences: trip.preferences || [], budget: trip.budget == null ? null : Number(trip.budget),
    items: trip.itinerary_items.map(item => {
      const place = item.locations || item.businesses;
      return {
        name: item.custom_name || place?.name || 'Điểm dừng',
        day: Number(String(item.note || '').match(/\[DAY:(\d+)\]/i)?.[1]) || dayOfPlan(item.planned_start_time, start),
        startTime: item.planned_start_time?.toISOString() || null, endTime: item.planned_end_time?.toISOString() || null,
        durationMinutes: item.duration_minutes, travelMinutes: item.travel_minutes, address: place?.address || null,
        latitude: place?.latitude == null ? null : Number(place.latitude), longitude: place?.longitude == null ? null : Number(place.longitude),
      };
    }),
  };
}
