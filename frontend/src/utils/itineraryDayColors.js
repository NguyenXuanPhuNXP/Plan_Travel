const DAY_COLORS = [
  ['#236447', '#eaf5ee', '#a7d5b9', '#263630'],
  ['#245b91', '#edf4fc', '#b1cdf0', '#253447'],
  ['#754398', '#f5eef9', '#d9bce7', '#392d43'],
  ['#90501f', '#fcf2e8', '#f4c19a', '#3d2e29'],
  ['#963f64', '#fbeef3', '#efb5cc', '#3d2c38'],
  ['#176773', '#e9f6f7', '#a8d8e2', '#263942'],
];

export function itineraryDayStyle(day) {
  // shortcut: colors repeat after six days; keep day labels visible for longer trips.
  const index = Number.isSafeInteger(day) && day > 0 ? day - 1 : 0;
  const [color, background, darkColor, darkBackground] = DAY_COLORS[index % DAY_COLORS.length];
  return {
    '--day-color': `light-dark(${color}, ${darkColor})`,
    '--day-background': `light-dark(${background}, ${darkBackground})`,
    '--day-fill': color,
  };
}

export function itineraryPinColor(day) {
  const index = Number.isSafeInteger(day) && day > 0 ? day - 1 : 0;
  // Advance by the golden angle so nearby days have distinct hues.
  const hue = (255 + index * 137.508) % 360;
  return `hsl(${hue.toFixed(2)} 30% 72%)`;
}
