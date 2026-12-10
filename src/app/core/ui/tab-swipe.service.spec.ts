import { ignored, switchTab } from './tab-swipe.service';

describe('tab swipe', () => {
  let page: HTMLElement;
  const rects = HTMLElement.prototype.getClientRects;
  let clicked: string[];

  beforeEach(() => {
    // jsdom has no layout: treat every element as visible.
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    clicked = [];
    page = document.createElement('div');
    page.className = 'ion-page';
    page.innerHTML = `
      <div role="tablist"><button class="active">A</button><button>B</button><button disabled>X</button><button>C</button></div>
      <main><p id="text">Body</p><input id="field" /><div class="nx-swipe"><a id="row">Row</a></div><div data-no-tab-swipe><span id="cal">1</span></div></main>`;
    page.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => clicked.push(b.textContent!)));
    document.body.appendChild(page);
  });

  afterEach(() => {
    page.remove();
    HTMLElement.prototype.getClientRects = rects;
  });

  const at = (id: string) => page.querySelector(`#${id}`)!;

  it('swipe left opens the next tab, skipping disabled ones', () => {
    expect(switchTab(at('text'), 1)).toBe(true);
    expect(clicked).toEqual(['B']);
    page.querySelector('.active')!.classList.remove('active');
    page.querySelectorAll('button')[1].setAttribute('aria-selected', 'true');
    switchTab(at('text'), 1);
    expect(clicked).toEqual(['B', 'C']);
  });

  it('stops at the first and last tab', () => {
    expect(switchTab(at('text'), -1)).toBe(false);
    expect(clicked).toEqual([]);
  });

  it('leaves form fields, swipe-to-delete rows and own-swipe areas alone', () => {
    expect(ignored(at('field'))).toBe(true);
    expect(ignored(at('row'))).toBe(true);
    expect(ignored(at('cal'))).toBe(true);
    expect(ignored(at('text'))).toBe(false);
  });

  it('does nothing on a page without tabs', () => {
    page.querySelector('[role="tablist"]')!.remove();
    expect(switchTab(at('text'), 1)).toBe(false);
  });
});
