import { Directive, ElementRef, Input, OnDestroy, OnInit, inject } from '@angular/core';

/**
 * Put on a row that stays at the top of the page while it scrolls (the figure cards): it tells the page, as --stick-top, how tall it is,
 * so the header of a data grid below it (a `.fit-page` table) can stop right under it instead of sliding beneath it.
 */
@Directive({ selector: '[appStickyRow]', standalone: true })
export class StickyRowDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The variable set on the parent: --stick-top for the cards; another name for a row pinned below them (the filter bar). */
  @Input() stickVar = '--stick-top';
  private observer: ResizeObserver | null = null;

  ngOnInit(): void {
    const host = this.el.nativeElement;
    const page = host.parentElement;
    if (!page) return;
    const apply = () => page.style.setProperty(this.stickVar, `${host.offsetHeight}px`);
    apply();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(apply);
      this.observer.observe(host);
    }
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.el.nativeElement.parentElement?.style.removeProperty(this.stickVar);
  }
}
