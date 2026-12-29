// Phones and tablets get a lighter picture and shorter engine searches. Add ?lite=1 or ?lite=0 to the address to compare.
const asked = new URLSearchParams(location.search).get('lite');
export const touch = matchMedia('(pointer: coarse)').matches;
export const lite = asked === null ? touch : asked === '1';
