
import { state } from "../store/data.js";
export const minuteAngle = (d) => ((d.getMinutes() + (d.getSeconds() + d.getMilliseconds() / 1000) / 60) * 6) % 360;
// minutes in one full turn of the dial: 12 h normally, 24 h in the 24-hour view (midnight at the top)
export const dialMin = () => (state.display.dial24 ? 1440 : 720);
export const dialAngle = (min) => ((min % dialMin()) / dialMin()) * 360; // minutes since midnight -> angle
export const hourAngle = (d) => dialAngle(d.getHours() * 60 + d.getMinutes() + (d.getSeconds() + d.getMilliseconds() / 1000) / 60);
