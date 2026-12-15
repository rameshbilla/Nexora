import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ADMIN_ROLES, can, Permission, PERMISSIONS, ROLE_LABELS } from '../core/permissions';

/** The role matrix, read from the same file the server enforces. */
@Component({
  selector: 'ax-roles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Roles & permissions</h1><p>Enforced by the server on every request. Change a person's role on the Administrators page.</p></div></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Permission</th>@for (r of roles; track r) { <th class="c">{{ label(r) }}</th> }</tr></thead>
        <tbody>@for (p of perms; track p.key) {
          <tr><td>{{ p.description }}<span class="cell-sub mono">{{ p.key }}</span></td>
            @for (r of roles; track r) { <td class="c">@if (can(r, p.key)) { <span class="yes" aria-label="Allowed">✓</span> } @else { <span class="no" aria-label="Not allowed">—</span> }</td> }</tr>
        }</tbody>
      </table></div>
      <p class="small muted" style="margin-top:12px">No role can see amounts, balances, transaction or note content. Support diagnostics (record counts and sync status) also need the user's time-limited permission from the app.</p>
    </div>
  `,
  styles: `.c { text-align: center; } .yes { color: var(--nx-success); font-weight: 700; } .no { color: var(--nx-muted); }`,
})
export class RolesPage {
  protected readonly roles = ADMIN_ROLES;
  protected readonly perms = (Object.keys(PERMISSIONS) as Permission[]).map((key) => ({ key, description: PERMISSIONS[key] }));
  protected readonly can = can;
  protected label(r: (typeof ADMIN_ROLES)[number]): string {
    return ROLE_LABELS[r];
  }
}
