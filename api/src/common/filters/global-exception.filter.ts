import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';

import {
  CommonErrorCodes,
  PG_CHECK_VIOLATION,
  PG_UNIQUE_VIOLATION,
} from '../constants/error-codes';
import { AppErrorBody } from '../exceptions';

const STATUS_CODES: Partial<Record<number, AppErrorBody['errorCode']>> = {
  [HttpStatus.UNAUTHORIZED]: CommonErrorCodes.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: CommonErrorCodes.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: CommonErrorCodes.RESOURCE_NOT_FOUND,
  [HttpStatus.CONFLICT]: CommonErrorCodes.CONFLICT,
  [HttpStatus.PAYLOAD_TOO_LARGE]: CommonErrorCodes.FILE_TOO_LARGE,
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const body = this.toBody(exception);
    if (body.statusCode >= 500) {
      // Only the error itself is logged — never request bodies, tokens or files.
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): AppErrorBody {
    if (exception instanceof ThrottlerException) {
      return {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        errorCode: CommonErrorCodes.TOO_MANY_REQUESTS,
        message: 'Muitas tentativas. Aguarde um pouco e tente novamente.',
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'object' && response && 'errorCode' in response) {
        return response as AppErrorBody;
      }
      const message =
        typeof response === 'string'
          ? response
          : Array.isArray((response as any)?.message)
            ? (response as any).message.join('; ')
            : ((response as any)?.message ?? exception.message);
      return {
        statusCode: status,
        errorCode:
          STATUS_CODES[status] ??
          (status >= 500 ? CommonErrorCodes.INTERNAL_ERROR : CommonErrorCodes.VALIDATION_FAILED),
        message,
      };
    }
    if (exception instanceof QueryFailedError) {
      const code = (exception as any).driverError?.code;
      if (code === PG_UNIQUE_VIOLATION) {
        return {
          statusCode: HttpStatus.CONFLICT,
          errorCode: CommonErrorCodes.CONFLICT,
          message: 'Registro duplicado.',
        };
      }
      if (code === PG_CHECK_VIOLATION) {
        return {
          statusCode: HttpStatus.CONFLICT,
          errorCode: CommonErrorCodes.CONFLICT,
          message: 'Operação recusada por uma regra de consistência dos dados.',
        };
      }
    }
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      errorCode: CommonErrorCodes.INTERNAL_ERROR,
      message: 'Erro inesperado. Tente novamente.',
    };
  }
}
