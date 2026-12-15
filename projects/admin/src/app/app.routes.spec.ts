import { routes } from './app.routes';

describe('routes', () => {
  it('protects every console screen behind sign-in', () => {
    const shell = routes.find((r) => r.path === '' && r.children);
    expect(shell?.canActivate?.length).toBe(1);
    // Every child except Settings (own account) is also gated by a permission.
    const ungated = shell!.children!.filter((c) => !c.canActivate?.length).map((c) => c.path);
    expect(ungated).toEqual(['settings']);
  });
});
