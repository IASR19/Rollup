import { ValidationError } from 'class-validator';

import { ValidationException } from './index';

function collect(errors: ValidationError[], parent: string, out: Record<string, string[]>) {
  for (const error of errors) {
    const path = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) out[path] = Object.values(error.constraints);
    if (error.children?.length) collect(error.children, path, out);
  }
}

export function validationExceptionFactory(errors: ValidationError[]) {
  const fieldErrors: Record<string, string[]> = {};
  collect(errors, '', fieldErrors);
  return new ValidationException(fieldErrors);
}
