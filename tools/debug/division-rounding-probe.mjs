const divide = (a, b) => {
  if (b === 0) return 0;
  const quotient = a / b,
    lower = Math.floor(quotient),
    fraction = quotient - lower;
  const result = fraction < 0.5 ? lower : fraction > 0.5 ? lower + 1 : lower % 2 === 0 ? lower : lower + 1;
  return result === 0 ? 0 : result;
};

console.log('10/3:', divide(10, 3));
console.log('-10/3:', divide(-10, 3));
console.log('10/-3:', divide(10, -3));
console.log('-10/-3:', divide(-10, -3));
