import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tenantAls } from './tenant.context';

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const requestId = request.id;
    
    return tenantAls.run({
      branchId: user?.branchId,
      bypassRls: user?.role === 'SUPER_ADMIN',
      requestId,
    }, () => {
      return next.handle();
    });
  }
}
