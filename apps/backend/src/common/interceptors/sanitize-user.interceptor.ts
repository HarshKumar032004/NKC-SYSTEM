import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class SanitizeUserInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    return next.handle().pipe(
      map(data => this.sanitize(data))
    );
  }

  private sanitize(data: any): any {
    if (!data) return data;

    if (Array.isArray(data)) {
      return data.map(item => this.sanitize(item));
    }

    if (typeof data === 'object') {
      const sanitized = { ...data };
      if ('passwordHash' in sanitized) delete sanitized.passwordHash;
      if ('mfaSecret' in sanitized) delete sanitized.mfaSecret;
      if ('mfaPendingSecret' in sanitized) delete sanitized.mfaPendingSecret;
      if ('resetTokenHash' in sanitized) delete sanitized.resetTokenHash;
      if ('backupCodes' in sanitized) delete sanitized.backupCodes;

      // Recursively sanitize nested objects
      for (const key in sanitized) {
        if (typeof sanitized[key] === 'object' && sanitized[key] !== null && !(sanitized[key] instanceof Date)) {
          sanitized[key] = this.sanitize(sanitized[key]);
        }
      }
      return sanitized;
    }

    return data;
  }
}
