import { Controller, Get, Post, Body, Patch, Param, Delete, UseGuards, Req, UsePipes } from '@nestjs/common';
import { BranchesService } from './branches.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { z } from 'zod';
import { CreateBranchDto, UpdateBranchDto, CreateBranchSchema } from '@nkc/shared-types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';

const trimmedNullableString = () =>
  z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v;
      const trimmed = v.trim();
      return trimmed === '' ? null : trimmed;
    },
    z.string().optional().nullable(),
  );

const StrictCreateBranchSchema = CreateBranchSchema.extend({
  name: z.string().trim().min(2, 'Branch name must be at least 2 non-whitespace characters').max(150),
  code: z.string().trim().min(2, 'Branch code must be at least 2 non-whitespace characters').max(20),
  address: z.string().trim().min(5, 'Address must be at least 5 non-whitespace characters'),
  contactPhone: z
    .string()
    .trim()
    .regex(/^[0-9+\-()\s]{10,20}$/, 'Contact phone must be 10-20 valid phone characters'),
  email: z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v;
      const trimmed = v.trim();
      return trimmed === '' ? null : trimmed;
    },
    z.string().email('Invalid email address').optional().nullable(),
  ),
  city: trimmedNullableString(),
  state: trimmedNullableString(),
  zipCode: trimmedNullableString(),
  managerName: trimmedNullableString(),
  receiptDisplayName: trimmedNullableString(),
  academicLevel: z.enum(['JUNIOR', 'SENIOR']).optional().default('SENIOR'),
});

const StrictUpdateBranchSchema = StrictCreateBranchSchema.partial();

@Controller('branches')
@AllowGlobalBranchAccess()
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Post()
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Manage, 'Branch')) // Only SUPER_ADMIN usually
  @UsePipes(new ZodValidationPipe(StrictCreateBranchSchema))
  create(@Body() createBranchDto: CreateBranchDto) {
    return this.branchesService.create(createBranchDto);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  // Any authenticated user can read branches (filtered down by service based on role)
  findAll(@Req() req: any) {
    return this.branchesService.findAll(req.user.role, req.user.branchId);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Read, 'Branch'))
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.branchesService.findOne(id, req.user.role, req.user.branchId);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Update, 'Branch'))
  @UsePipes(new ZodValidationPipe(StrictUpdateBranchSchema))
  update(@Param('id') id: string, @Body() updateBranchDto: UpdateBranchDto) {
    return this.branchesService.update(id, updateBranchDto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Delete, 'Branch'))
  remove(@Param('id') id: string) {
    return this.branchesService.remove(id);
  }
}
