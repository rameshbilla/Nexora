import { IonRouterOutlet, NavController } from '@ionic/angular';

/**
 * Goes to the previous screen in the app's stack. When there is none (opened from a
 * notification, a share, or after a replaced screen) goes to the fallback instead of
 * walking browser history, which could land on the lock or sign-in screen.
 */
export async function goBack(outlet: IonRouterOutlet | null, nav: NavController, fallback: string): Promise<void> {
  if (outlet?.canGoBack()) await outlet.pop();
  else await nav.navigateBack(fallback);
}
