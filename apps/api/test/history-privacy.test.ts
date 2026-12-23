import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { startApp, signInAsTeamMember } from './helpers.ts';

it('keeps new and historical invitation addresses private and limits Observer contact access', async () => {
  const t = await startApp();
  try {
    const ownerEmail = randomUUID() + '@example.com';
    const owner = await signInAsTeamMember(t, ownerEmail);
    const call = (
      cookie: string,
      url: string,
      method: 'GET' | 'POST' | 'DELETE' = 'GET',
      payload?: object,
    ) => t.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
    const p =
      '/api/projects/' +
      (await call(owner.cookie, '/api/projects', 'POST', { name: 'Contact visibility' })).json().id;
    const email = randomUUID() + '@example.com';
    const invite = await call(owner.cookie, p + '/members', 'POST', {
      email,
      roles: ['developer'],
    });
    expect(invite.statusCode).toBe(202);
    expect(
      (await call(owner.cookie, p + '/invitations/' + invite.json().id, 'DELETE')).statusCode,
    ).toBe(204);
    const valid = (await call(owner.cookie, p + '/activity')).json();
    expect(valid).toContainEqual(expect.objectContaining({ previous: { email } }));
    expect(valid).toContainEqual(
      expect.objectContaining({ next: expect.objectContaining({ email }) }),
    );
    for (const role of ['developer', 'tester', 'observer']) {
      const address = randomUUID() + '@example.com';
      const member = await signInAsTeamMember(t, address);
      expect(
        (await call(owner.cookie, p + '/members', 'POST', { email: address, roles: [role] }))
          .statusCode,
      ).toBe(201);
      const project = await call(member.cookie, p);
      const users = await call(member.cookie, '/api/users');
      expect(project.statusCode).toBe(200);
      expect(users.statusCode).toBe(200);
      for (const res of [project, users]) {
        expect(res.body.includes(ownerEmail)).toBe(role !== 'observer');
        expect(res.body).toContain(address);
      }
      const history = await call(member.cookie, p + '/activity');
      if (role !== 'observer') expect(history.statusCode).toBe(200);
      expect(history.body).not.toContain(email);
    }
  } finally {
    await t.close();
  }
});
