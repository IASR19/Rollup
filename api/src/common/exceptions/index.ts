import { HttpException, HttpStatus } from '@nestjs/common';

import { CommonErrorCode, CommonErrorCodes } from '../constants/error-codes';

export interface AppErrorBody {
  statusCode: number;
  errorCode: CommonErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: Record<string, unknown>;
}

export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    errorCode: CommonErrorCode,
    message: string,
    extra?: Partial<AppErrorBody>,
  ) {
    super({ statusCode: status, errorCode, message, ...extra } satisfies AppErrorBody, status);
  }
}

export class BusinessException extends AppException {
  constructor(errorCode: CommonErrorCode, message: string, details?: Record<string, unknown>) {
    super(HttpStatus.BAD_REQUEST, errorCode, message, details ? { details } : undefined);
  }
}

export class ConflictException extends AppException {
  constructor(errorCode: CommonErrorCode, message: string, details?: Record<string, unknown>) {
    super(HttpStatus.CONFLICT, errorCode, message, details ? { details } : undefined);
  }
}

export class ResourceNotFoundException extends AppException {
  constructor(resource: string) {
    super(
      HttpStatus.NOT_FOUND,
      CommonErrorCodes.RESOURCE_NOT_FOUND,
      `${resource} não encontrado(a).`,
    );
  }
}

export class ValidationException extends AppException {
  constructor(fieldErrors: Record<string, string[]>, message = 'Dados inválidos.') {
    super(HttpStatus.BAD_REQUEST, CommonErrorCodes.VALIDATION_FAILED, message, { fieldErrors });
  }
}

export class UnauthorizedOperationException extends AppException {
  constructor(message = 'Você não tem permissão para esta operação.') {
    super(HttpStatus.FORBIDDEN, CommonErrorCodes.FORBIDDEN, message);
  }
}
