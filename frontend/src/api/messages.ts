const messages = new Map<string, string>([
  ['division_by_zero', 'Cannot divide by zero'],
  ['negative_sqrt', 'Cannot take the square root of a negative number'],
  ['non_integer_exponent', 'The exponent must be a whole number'],
  ['exponent_too_large', 'The exponent is too large (limit: 1000)'],
  ['zero_to_negative_power', 'Zero cannot be raised to a negative power'],
  ['result_too_large', 'The result would be too large'],
  ['invalid_operand', 'Invalid number'],
  ['operand_too_long', 'The number is too long'],
  ['invalid_precision', 'Invalid FIX setting'],
  ['invalid_request', 'The calculator sent an invalid request'],
  ['request_too_large', 'The expression is too large'],
  ['internal_error', 'The calculator service ran into a problem'],
  ['network_error', 'Cannot reach the calculator service'],
  ['timeout', 'The calculator service took too long to answer'],
  ['service_unavailable', 'The calculator service is unavailable'],
  ['bad_response', 'The calculator service sent an unexpected response'],
]);

export function messageFor(code: string, serverMessage?: string): string {
  return messages.get(code) ??
    (serverMessage?.trim() ? serverMessage : 'The calculator reported an error');
}
