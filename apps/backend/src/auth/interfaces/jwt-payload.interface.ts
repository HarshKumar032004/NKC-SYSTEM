export interface JwtPayload {
  id?: string; // normalized userId attached by JwtStrategy.validate
  sub: string; // userId
  email: string;
  role: string;
  branchId: string;
  isSystemRole?: boolean;
  jti?: string;
  iat?: number;
  exp?: number;
}
