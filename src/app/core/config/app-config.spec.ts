import { arrangeItems, blockFor, compareVersions, FeatureConfig, featureForUrl, maintenanceOf, parseConfig } from './app-config';

const f = (key: string, route: string, over: Partial<FeatureConfig> = {}): FeatureConfig => ({
  key,
  name: key,
  route,
  enabled: true,
  plans: ['free', 'premium'],
  maintenance: false,
  maintenance_message: '',
  min_app_version: '0.0.0',
  sort_order: 0,
  ...over,
});

describe('app config rules', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('1.2.10', '1.2.9')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.1', '0.1.0')).toBe(0);
    expect(compareVersions('0.9.9', '1.0.0')).toBe(-1);
    expect(compareVersions('garbage', '0.0.1')).toBe(-1);
  });

  it('matches the most specific feature route only on whole path segments', () => {
    const list = [f('money', '/money'), f('bills', '/finance/bills'), f('notes', '/notes')];
    expect(featureForUrl(list, '/finance/bills/123?x=1')?.key).toBe('bills');
    expect(featureForUrl(list, '/money')?.key).toBe('money');
    expect(featureForUrl(list, '/moneybox')).toBeNull();
    expect(featureForUrl(list, '/finance/accounts')).toBeNull();
    expect(featureForUrl(list, '/tabs/home')).toBeNull();
  });

  it('blocks for the right reason, in priority order', () => {
    expect(blockFor(null, 'free', '0.1.0')).toBeNull();
    expect(blockFor(f('a', '/a'), 'free', '0.1.0')).toBeNull();
    expect(blockFor(f('a', '/a', { enabled: false, maintenance: true }), 'free', '0.1.0')?.reason).toBe('disabled');
    expect(blockFor(f('a', '/a', { maintenance: true }), 'free', '0.1.0')?.reason).toBe('maintenance');
    expect(blockFor(f('a', '/a', { plans: ['premium'] }), 'free', '0.1.0')?.reason).toBe('plan');
    expect(blockFor(f('a', '/a', { plans: ['premium'] }), 'premium', '0.1.0')).toBeNull();
    expect(blockFor(f('a', '/a', { min_app_version: '0.2.0' }), 'free', '0.1.0')?.reason).toBe('update');
  });

  it('reads server JSON defensively', () => {
    expect(parseConfig(null)).toBeNull();
    expect(parseConfig('x')).toBeNull();
    const c = parseConfig({ features: [{ key: 'a' }, null, 5], settings: { maintenance_mode: { enabled: true, message: 'Back soon' } } })!;
    expect(c.features.length).toBe(1);
    expect(c.categories).toEqual([]);
    expect(maintenanceOf(c)).toEqual({ enabled: true, message: 'Back soon' });
    expect(maintenanceOf(null)).toEqual({ enabled: false, message: '' });
  });

  it('arranges items by saved order, keeps new items after, and drops hidden ones', () => {
    const items = ['a', 'b', 'c', 'd'];
    expect(arrangeItems(items, (x) => x, [], [])).toEqual(['a', 'b', 'c', 'd']);
    expect(arrangeItems(items, (x) => x, ['c', 'a'], ['b'])).toEqual(['c', 'a', 'd']);
    expect(arrangeItems(items, (x) => x, ['zz', 'd'], [])).toEqual(['d', 'a', 'b', 'c']);
  });
});
