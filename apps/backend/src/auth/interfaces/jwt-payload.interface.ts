export interface JwtPayload {
  id?: string; // normalized userId attached by JwtStrategy.validate
  sub: string; // userId
  email: string;
  name?: string | null;
  phone?: string | null;
  designation?: string | null;
  role: string;
  branchId: string;
  branchName?: string | null;
  isSystemRole?: boolean;
  jti?: string;
  iat?: number;
  exp?: number;
}
