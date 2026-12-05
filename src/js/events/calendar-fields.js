import { GOOGLE_COLORS, parseGuests } from "../domain/calendar-fields.js";

/* The Google Calendar part of the one event form: location, notes, guests and Google colour.
   Creating an event here is also creating its calendar entry: Calendar.gs copies these fields. */
export const calendarFieldsHtml = () => `
      <div class="evCal" data-calfields>
        <p class="evCalHead">Google Calendar</p>
        <label class="evField"><span>Location</span><input type="text" class="txt" data-f="location" maxlength="200" autocomplete="off" aria-label="Event location" /></label>
        <label class="evField"><span>Notes</span><textarea class="txt" data-f="notes" rows="2" maxlength="1000" aria-label="Event notes"></textarea></label>
        <label class="evField"><span>Guests (comma separated emails)</span><input type="text" class="txt" data-f="guests" autocomplete="off" aria-label="Event guests" /></label>
        <label class="evField"><span>Calendar colour</span><select data-f="gcolor" aria-label="Calendar colour"><option value="">(category colour)</option>${GOOGLE_COLORS.map((c) => `<option value="${c}">${c}</option>`).join("")}</select></label>
      </div>`;

/** Fill the fields from the model. */
export function fillCalendarFields(q, model) {
  q("location").value = model.location || "";
  q("notes").value = model.notes || "";
  q("guests").value = (model.guests || []).join(", ");
  q("gcolor").value = model.gcolor || "";
}

/** Apply one edited field to the model; returns true when it was one of ours. */
export function editCalendarField(model, f, value) {
  if (f === "guests") model.guests = parseGuests(value);
  else if (f === "location" || f === "notes" || f === "gcolor") model[f] = value;
  else return false;
  return true;
}
