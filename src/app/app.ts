import { Component, inject, OnInit } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { AuthService } from './core/auth/auth.service';
import { registerAppIcons } from './core/icons';

@Component({
  selector: 'nx-root',
  imports: [IonApp, IonRouterOutlet],
  template: `
    <ion-app>
      <ion-router-outlet />
    </ion-app>
  `,
})
export class App implements OnInit {
  private readonly auth = inject(AuthService);

  constructor() {
    registerAppIcons();
  }

  ngOnInit(): void {
    void this.auth.init();
  }
}
