import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CategoryView, MedicineService } from './medicine.service';

/** Built-in categories plus the user's own. */
@Component({
  selector: 'nx-medicine-categories',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Medicine categories" fallback="/medicines" />
      <main class="nx-page">
        <p class="md-note"><ion-icon name="information-circle-outline"></ion-icon><span>Categories only organise your list. A medicine in “Fever” is not suitable for everyone with a fever.</span></p>
        <form class="nx-card md-in" (submit)="$event.preventDefault(); save()">
          <div class="nx-field"><label for="mc-name">{{ editing() ? 'Rename category' : 'New category' }}</label><input id="mc-name" maxlength="40" [value]="name()" (input)="name.set($any($event.target).value)" /></div>
          <div class="md-row-acts" style="margin: 0"><button class="nx-btn sm" type="submit" [disabled]="busy() || !name().trim()">{{ editing() ? 'Save' : 'Add' }}</button>
            @if (editing()) { <button class="nx-btn sm ghost" type="button" (click)="edit(null)">Cancel</button> }</div>
        </form>
        <div class="nx-list">
          @for (c of svc.categories(); track c.id) {
            <div>
              <a class="nx-row" routerLink="/medicines/search" [queryParams]="{ cat: c.id }"><span [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon" aria-hidden="true"></ion-icon></span><span class="body"><span class="title">{{ c.name }}</span><span class="sub">{{ c.custom ? 'Your category' : 'Built in' }}</span></span><span class="trail">{{ svc.categoryCounts().get(c.id) ?? 0 }}</span></a>
              @if (c.custom) {
                <div class="md-row-acts"><button class="nx-btn sm outline" type="button" (click)="edit(c)">Rename</button>
                  @if (asking() === c.id) { <button class="nx-btn sm danger" type="button" (click)="remove(c)" [disabled]="busy()">Delete? Medicines are kept</button> } @else { <button class="nx-btn sm ghost" type="button" (click)="asking.set(c.id)">Delete</button> }</div>
              }
            </div>
          }
        </div>
      </main>
    </ion-content>
  `,
})
export class MedicineCategoriesPage {
  readonly svc = inject(MedicineService);
  private readonly toast = inject(ToastService);
  readonly name = signal('');
  readonly editing = signal<string | null>(null);
  readonly asking = signal<string | null>(null);
  readonly busy = signal(false);

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  edit(c: CategoryView | null): void {
    this.editing.set(c?.id ?? null);
    this.name.set(c?.name ?? '');
  }

  save(): Promise<void> {
    return this.run(async () => {
      await this.svc.saveCategory(this.editing(), this.name());
      this.edit(null);
    });
  }

  remove(c: CategoryView): Promise<void> {
    return this.run(async () => {
      await this.svc.deleteCategory(c.id);
      this.asking.set(null);
      if (this.editing() === c.id) this.edit(null);
    });
  }

  private async run(job: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await job();
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
