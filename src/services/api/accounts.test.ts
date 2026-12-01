import { expect, it, vi } from 'vitest';
import { awaitingActivation, createAccountsApi } from './accounts';
import { ServiceError } from '../contracts';
const id = '01900000-0000-7000-8000-000000000001';
const orgId = '01900000-0000-7000-8000-000000000002';
const targetId = '01900000-0000-7000-8000-000000000003';
const admin = { id, role: 'Admin' as const, orgId: '' };
const center = { id, role: 'CenterAdmin' as const, orgId };
const target = {
  id: targetId,
  fullName: 'Test',
  email: 'test@example.test',
  role: 'Caregiver',
  organizationId: orgId,
  phoneNumber: null,
  avatarUrl: null,
  isActive: true,
  deletedAt: null,
  lastLoginAt: null,
  createdAt: '2026-09-26',
  updatedAt: '2026-09-26',
};
const values = {
  fullName: 'Test',
  phoneNumber: '',
  avatarUrl: '',
  email: target.email,
  password: 'Password@1',
  role: 'Caregiver' as const,
  organizationId: orgId,
};
it('checks fresh scope and soft deletion before writes, and blocks self-delete/deactivation', async () => {
  const get = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[0]>>(async () => ({
    ...target,
    organizationId: id,
  }));
  const write = vi.fn(async () => target);
  const api = createAccountsApi(get, write);
  await expect(api.update(center, targetId, values)).rejects.toMatchObject({ status: 403 });
  await expect(api.remove(center, targetId)).rejects.toMatchObject({ status: 403 });
  await expect(api.remove(admin, id)).rejects.toMatchObject({ status: 422 });
  await expect(api.status(admin, id, false)).rejects.toMatchObject({ status: 422 });
  get.mockResolvedValue({ ...target, deletedAt: '2026-09-26' });
  await expect(api.resetPassword(admin, targetId, values.password)).rejects.toMatchObject({
    status: 422,
  });
  expect(write).not.toHaveBeenCalled();
});
it('limits CenterAdmin create roles and forces own active organization', async () => {
  const get = vi.fn(async () => ({ id: orgId, isActive: true, deletedAt: null }));
  const write = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[1]>>(async () => target);
  const api = createAccountsApi(get, write);
  await expect(api.create(center, { ...values, role: 'Admin' })).rejects.toMatchObject({
    status: 403,
  });
  await expect(api.create(center, { ...values, fullName: 'A' })).rejects.toMatchObject({
    status: 400,
  });
  await expect(api.create(admin, { ...values, organizationId: '' })).rejects.toMatchObject({
    status: 400,
  });
  await api.create(center, { ...values, organizationId: id });
  expect(get).toHaveBeenCalledWith('/api/organizations/me');
  expect(JSON.parse(String(write.mock.calls[0][1].body)).organizationId).toBe(orgId);
  get.mockResolvedValue({ id: orgId, isActive: false, deletedAt: null });
  await expect(api.create(center, values)).rejects.toMatchObject({ status: 403 });
  expect(write).toHaveBeenCalledTimes(1);
});
it('maps update/reset separately, validates passwords, and handles delete 204 without retries', async () => {
  const write = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[1]>>(async () => target);
  const api = createAccountsApi(async () => target, write);
  await api.update(admin, targetId, values);
  expect(JSON.parse(String(write.mock.calls[0][1].body))).toEqual({
    fullName: 'Test',
    phoneNumber: '',
    avatarUrl: '',
  });
  await expect(api.resetPassword(admin, targetId, 'weak')).rejects.toMatchObject({ status: 400 });
  write.mockResolvedValue(undefined);
  await api.resetPassword(center, targetId, values.password);
  expect(JSON.parse(String(write.mock.calls[1][1].body))).toEqual({ newPassword: values.password });
  await api.remove(admin, targetId);
  expect(write).toHaveBeenLastCalledWith('/api/users/' + targetId, { method: 'DELETE' });
});
it('sends pagination/filters and rejects a CenterAdmin list from another organization', async () => {
  const data = {
    items: [target],
    page: 2,
    pageSize: 10,
    totalCount: 11,
    totalPages: 2,
    hasPreviousPage: true,
    hasNextPage: false,
  };
  const get = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[0]>>(async () => data);
  const api = createAccountsApi(get);
  const signal = new AbortController().signal;
  const filters = {
    page: 2,
    search: 'A & B',
    role: 'Caregiver',
    active: 'false',
    deleted: 'false',
    organizationId: id,
  };
  await api.list(center, filters, signal);
  const query = new URL(get.mock.calls[0][0], 'http://test').searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    page: '2',
    search: 'A & B',
    organizationId: orgId,
    isActive: 'false',
  });
  expect(get.mock.calls[0][1]).toBe(signal);
  get.mockResolvedValue({ ...data, items: [{ ...target, organizationId: id }] });
  await expect(api.list(center, filters)).rejects.toMatchObject({ status: 403 });
});
it('lists active organization accounts for CenterAdmin pickers and stops at the last page', async () => {
  const page = (items: unknown[], hasNextPage: boolean) => ({
    items,
    page: 1,
    pageSize: 100,
    totalCount: items.length,
    totalPages: 1,
    hasPreviousPage: false,
    hasNextPage,
  });
  const get = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[0]>>(async (path) =>
    String(path).includes('page=1&')
      ? page([target, { ...target, id: id, isActive: false }], true)
      : page([{ ...target, id: orgId, deletedAt: '2026-10-01' }], false),
  );
  const result = await createAccountsApi(get).options(center, 'Caregiver');
  expect(result).toEqual({ items: [target], complete: true });
  const query = new URL('https://test' + get.mock.calls[0][0]).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    pageSize: '100',
    role: 'Caregiver',
    isActive: 'true',
    isDeleted: 'false',
    organizationId: orgId,
  });
  expect(get).toHaveBeenCalledTimes(2);
  await expect(createAccountsApi(get).options(admin, 'Caregiver')).rejects.toMatchObject({
    status: 403,
  });
  get.mockResolvedValue(page([{ ...target, organizationId: id }], false));
  await expect(createAccountsApi(get).options(center, 'Caregiver')).rejects.toMatchObject({
    status: 403,
  });
});

it('points create errors at the wrong fields instead of one generic sentence', async () => {
  const write = vi.fn();
  const api = createAccountsApi(vi.fn(), write);
  const base = {
    fullName: 'Nguyễn Văn An',
    phoneNumber: '',
    avatarUrl: '',
    email: 'an@example.test',
    password: 'Password@1',
    role: 'Caregiver' as const,
    organizationId: id,
  };
  await expect(api.create(admin, { ...base, phoneNumber: '12345' })).rejects.toMatchObject({
    status: 400,
    fields: { phoneNumber: expect.stringContaining('10 số') },
  });
  await expect(api.create(admin, { ...base, fullName: 'A' })).rejects.toMatchObject({
    fields: { fullName: expect.stringContaining('2 đến 200') },
  });
  await expect(api.create(admin, { ...base, organizationId: '' })).rejects.toMatchObject({
    fields: { organizationId: expect.stringContaining('tổ chức') },
  });
  const viu = { ...base, role: 'VisuallyImpaired' as const, emailVerificationCode: '123456' };
  await expect(api.create(admin, { ...viu, password: 'password1' })).rejects.toMatchObject({
    fields: { password: expect.stringContaining('chữ hoa') },
  });
  await expect(api.create(admin, { ...viu, emailVerificationCode: '12' })).rejects.toMatchObject({
    fields: { emailVerificationCode: expect.stringContaining('6 chữ số') },
  });
  expect(write).not.toHaveBeenCalled();
});
it('BR-70: staff and admins are invited without a password; a VIU sends password and emailed code', async () => {
  const get = vi.fn(async () => ({ id: orgId, isActive: true, deletedAt: null }));
  const write = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[1]>>(async () => ({
    ...target,
    emailVerifiedAt: null,
  }));
  const api = createAccountsApi(get, write);
  const created = await api.create(center, values);
  const staff = JSON.parse(String(write.mock.calls[0][1].body));
  expect(staff).not.toHaveProperty('password');
  expect(staff).not.toHaveProperty('emailVerificationCode');
  expect(awaitingActivation(created)).toBe(true);
  write.mockResolvedValue({ ...target, role: 'VisuallyImpaired', emailVerifiedAt: '2026-12-01' });
  await api.create(center, {
    ...values,
    role: 'VisuallyImpaired',
    emailVerificationCode: ' 654321 ',
  });
  expect(JSON.parse(String(write.mock.calls[1][1].body))).toMatchObject({
    password: values.password,
    emailVerificationCode: '654321',
    role: 'VisuallyImpaired',
  });
  // Older BEs do not send the field: never show "pending" for them.
  expect(awaitingActivation({ ...created, emailVerifiedAt: undefined })).toBe(false);
});
it('BR-70: resends an invitation and explains why a pending account cannot get a password', async () => {
  const get = vi.fn(async () => target);
  const write = vi.fn<NonNullable<Parameters<typeof createAccountsApi>[1]>>(async () => undefined);
  const api = createAccountsApi(get, write);
  await api.resendInvitation(center, targetId);
  expect(write).toHaveBeenLastCalledWith('/api/users/' + targetId + '/resend-invitation', {
    method: 'POST',
  });
  write.mockRejectedValueOnce(new ServiceError('x', 422, {}, 'ACCOUNT_NOT_ACTIVATED'));
  await expect(api.resetPassword(center, targetId, 'Password@1')).rejects.toThrow(
    'Gửi lại lời mời',
  );
  write.mockRejectedValueOnce(new ServiceError('x', 422, {}, 'EMAIL_NOT_VERIFIED'));
  await expect(api.resetPassword(center, targetId, 'Password@1')).rejects.toThrow('Quên mật khẩu');
});
