import { IsEmail, IsNotEmpty, IsString, IsStrongPassword } from 'class-validator';
import { TrimString } from '../../common/dto/trim.decorator';

export class LoginDto {
  @TrimString()
  @IsEmail({}, { message: 'Invalid email format' })
  @IsNotEmpty({ message: 'Email is required' })
  email!: string;

  @IsString()
  @IsNotEmpty({ message: 'Password is required' })
  password!: string;
}

export class VerifyMfaDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'MFA challenge token is required' })
  mfaChallengeToken!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'MFA token is required' })
  token!: string;
}

export class ConfirmMfaSetupDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'MFA token is required' })
  token!: string;
}

export class DisableMfaDto {
  @IsString()
  @IsNotEmpty({ message: 'Current password is required to disable 2FA' })
  password!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Authenticator 6-digit code or backup code is required' })
  token!: string;
}

export class ForgotPasswordDto {
  @TrimString()
  @IsEmail({}, { message: 'Invalid email format' })
  @IsNotEmpty({ message: 'Email is required' })
  email!: string;
}

export class ResetPasswordDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Token is required' })
  token!: string;

  @IsString()
  @IsNotEmpty({ message: 'Password is required' })
  @IsStrongPassword({
    minLength: 12,
    minLowercase: 1,
    minUppercase: 1,
    minNumbers: 1,
    minSymbols: 1,
  }, { message: 'Password must be at least 12 characters long, and contain lowercase, uppercase, numbers, and symbols.' })
  newPassword!: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Current password is required' })
  currentPassword!: string;

  @IsString()
  @IsNotEmpty({ message: 'New password is required' })
  @IsStrongPassword({
    minLength: 12,
    minLowercase: 1,
    minUppercase: 1,
    minNumbers: 1,
    minSymbols: 1,
  }, { message: 'Password must be at least 12 characters long, and contain lowercase, uppercase, numbers, and symbols.' })
  newPassword!: string;
}
