import { IsNotEmpty, IsString, Matches, Validate } from 'class-validator';
import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { isValidCalendarDate } from '../attendance-utils';

@ValidatorConstraint({ name: 'isCalendarDate', async: false })
export class IsCalendarDateConstraint implements ValidatorConstraintInterface {
  validate(dateStr: string, _args: ValidationArguments) {
    return typeof dateStr === 'string' && isValidCalendarDate(dateStr);
  }

  defaultMessage(_args: ValidationArguments) {
    return 'date must be a valid Gregorian calendar date in YYYY-MM-DD format within the 2000-2099 year range';
  }
}

export class ReconcileAlertsDto {
  @IsNotEmpty({ message: 'date is required' })
  @IsString({ message: 'date must be a string' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be in YYYY-MM-DD format' })
  @Validate(IsCalendarDateConstraint)
  date!: string;
}
