import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { RELATIONSHIPS } from '../../../shared/domain/personal-vault';
import { VaultPerson } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { VaultService } from '../vault.service';

/** You and your family members; each person's details and documents. */
@Component({
  selector: 'nx-vault-people',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="People" fallback="/vault">
        <a class="nx-icon-btn add" routerLink="/vault/people/new" aria-label="Add family member"><ion-icon name="person-add-outline"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (!svc.self()) {
          <a class="nx-card cta" routerLink="/vault/people/new" [queryParams]="{ rel: 'self' }">
            <ion-icon name="person-circle-outline"></ion-icon>
            <span><b>Add your personal information</b><small>Name, date of birth, addresses, emergency contact. Every field is optional.</small></span>
          </a>
        }
        <div class="nx-list">
          @for (p of svc.persons(); track p.id) {
            <div class="nx-card person">
              <a class="nx-row" [routerLink]="['/vault/people', p.id]">
                <span class="nx-tile" [class]="'nx-tile ' + (p.relationship === 'self' ? 'violet' : 'blue')"><ion-icon [name]="p.relationship === 'self' ? 'person-circle-outline' : 'people-outline'"></ion-icon></span>
                <span class="body"><span class="title">{{ p.display_name }}</span><span class="sub">{{ rel(p) }} · {{ count(p) }} document{{ count(p) === 1 ? '' : 's' }}</span></span>
                <ion-icon name="create-outline" class="nx-muted"></ion-icon>
              </a>
              <a class="docs" [routerLink]="['/vault/browse']" [queryParams]="{ person: p.id }">View documents <ion-icon name="chevron-forward"></ion-icon></a>
            </div>
          }
        </div>
        <p class="nx-muted note"><ion-icon name="lock-closed-outline"></ion-icon> Family members' details are visible only to you. They are not shared with anyone.</p>
      </main>
    </ion-content>
  `,
  styles: `
    .add { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    .cta { display: flex; gap: 12px; align-items: center; text-decoration: none; color: inherit; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 45%, transparent); box-shadow: none; }
    .cta ion-icon { font-size: 30px; color: var(--nx-primary); flex: none; }
    .cta span { display: flex; flex-direction: column; }
    .cta small { color: var(--nx-muted); font-size: 12.5px; }
    .person { padding: 0; }
    .docs { display: flex; justify-content: flex-end; align-items: center; gap: 4px; font-size: 12.5px; color: var(--nx-primary); text-decoration: none; padding: 0 14px 10px; }
    .note { display: flex; gap: 6px; align-items: center; font-size: 12.5px; }
  `,
})
export class VaultPeoplePage implements OnInit {
  readonly svc = inject(VaultService);

  ngOnInit(): void {
    void this.svc.load();
  }

  rel(p: VaultPerson): string {
    return RELATIONSHIPS[p.relationship];
  }

  count(p: VaultPerson): number {
    return this.svc.documents().filter((d) => d.person_id === p.id).length;
  }
}
