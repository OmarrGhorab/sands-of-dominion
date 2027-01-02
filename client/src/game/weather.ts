import { WEATHER } from "../generated/interface";

export type WeatherKey = (typeof WEATHER)[number];
export const weatherKey = (weather: number): WeatherKey => WEATHER[weather] ?? "clear";
