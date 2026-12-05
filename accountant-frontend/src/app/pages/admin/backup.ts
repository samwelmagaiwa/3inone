import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GPager } from '../groups/g-pager';
import { SaBase } from './sa-base';

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/** The word that must be typed to bring a backup back (the server asks for the same). */
export const RESTORE_WORD = 'RESTORE';

/** A size in bytes the way a person reads it: "850 KB", "12.4 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Backup and restore (the phone's "Backup"): keep a copy of every business's data on the server, see the copies, and bring one back. Making
 * a copy takes a moment (it is done in the background); bringing one back first saves a safety copy of what is there now, and needs the word
 * RESTORE typed.
 */
@Component({
  selector: 'app-sa-backup',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, GPager],
  template: `
    <div class="ad ph-page" data-testid="sa-backup">
      <div class="g-pin">
        <div class="ph-tiles g-tiles-row">
          <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('sa.bk.total') }}</span><b data-testid="sa-bk-total">{{ files().length }}</b></div>
          <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('sa.bk.last') }}</span><b data-testid="sa-bk-last">{{ last() ? when(last()) : '—' }}</b></div>
        </div>
      </div>
      <div class="g-toolbar">
        <button type="button" class="btn-primary ph-btn" [disabled]="busy()" (click)="make()" data-testid="sa-bk-make">{{ i18n.t('sa.bk.make') }}</button>
        <button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('common.refresh') }}</button>
        <span class="g-count">{{ i18n.t('g.count', files().length) }}</span>
      </div>
      @if (error()) { <section class="ph-card"><p data-testid="sa-bk-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section> }

      <div class="table-scroll-container fit-page" data-testid="sa-bk-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.bk.file') }}</th>
              <th>{{ i18n.t('sa.bk.kind') }}</th>
              <th class="text-right">{{ i18n.t('sa.bk.size') }}</th>
              <th>{{ i18n.t('sa.bk.made') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (f of paged(files()); track f['filename']) {
              <tr [attr.data-testid]="'sa-bk-' + $index">
                <td class="no-col">{{ rowNo($index, curPage(files()), lsize()) }}</td>
                <td class="font-bold g-long" [title]="f['filename']">{{ f['filename'] }}</td>
                <td><span class="ph-badge" [class]="f['kind'] === 'backup' ? 'ph-good' : 'ph-warn'">{{ i18n.t('sa.bk.k.' + kind(f)) }}</span></td>
                <td class="text-right">{{ size(f) }}</td>
                <td>{{ when(f) }}</td>
                <td class="text-right"><app-row-menu [items]="menu()" [testid]="'sa-bk-menu-' + $index" (picked)="restore(f)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="ph-muted" data-testid="sa-bk-empty">{{ i18n.t('sa.bk.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <app-g-pager [total]="files().length" [page]="curPage(files())" [size]="lsize()" testid="sa-bk-pager" (pageChange)="lpage.set($event)" (sizeChange)="lsize.set($event); lpage.set(1)" />
    </div>

    <app-modal-dialog [show]="!!target()" [eyebrow]="i18n.t('sa.bk.restore')" [title]="target()?.['filename'] ?? ''" size="md" (close)="target.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-bk-modal">
        <p class="form-error" role="alert">{{ i18n.t('sa.bk.warn') }}</p>
        <div><label class="modal-label req" for="bkWord">{{ i18n.t('sa.bk.type', word) }}</label><input id="bkWord" name="bkWord" class="modal-input" autocomplete="off" [ngModel]="typed()" (ngModelChange)="typed.set($event)" data-testid="sa-bk-word" /></div>
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-bk-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="target.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-danger" [disabled]="busy()" (click)="go()" data-testid="sa-bk-go">{{ i18n.t('sa.bk.restore') }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class SaBackupPage extends SaBase implements OnInit {
  protected readonly word = RESTORE_WORD;
  protected readonly files = signal<Row[]>([]);
  protected readonly target = signal<Row | null>(null);
  protected readonly typed = signal('');
  protected readonly formError = signal('');

  ngOnInit(): void {
    void this.load();
  }

  protected last(): Row | null {
    return this.files()[0] ?? null;
  }

  protected when(f: Row | null): string {
    const s = text(f?.['created_at']);

    return s ? this.day(s.slice(0, 10)) + ' ' + s.slice(11, 16) : '';
  }

  protected size(f: Row): string {
    return sizeText(this.n(f['size_bytes']));
  }

  protected kind(f: Row): string {
    const k = text(f['kind']);

    return ['backup', 'pre_restore', 'before_removing_business'].includes(k) ? k : 'backup';
  }

  protected menu(): MenuItem[] {
    return [{ id: 'restore', label: this.i18n.t('sa.bk.restore'), danger: true }];
  }

  async load(): Promise<void> {
    this.error.set('');
    try {
      this.files.set(((await this.api.get('/auth/admin/backup'))['backups'] ?? []) as Row[]);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  protected async make(): Promise<void> {
    if (!(await this.sure(this.i18n.t('sa.bk.make.title'), this.i18n.t('sa.bk.make.ask'), this.i18n.t('sa.bk.make')))) return;
    if (await this.act(() => this.api.post('/auth/admin/backup'), this.i18n.t('sa.bk.making'))) await this.load();
  }

  protected restore(f: Row): void {
    this.typed.set('');
    this.formError.set('');
    this.target.set(f);
  }

  protected async go(): Promise<void> {
    const f = this.target();
    if (!f) return;
    if (this.typed().trim() !== RESTORE_WORD) return this.formError.set(this.i18n.t('sa.bk.word.need', RESTORE_WORD));
    this.formError.set('');
    if (await this.act(() => this.api.post('/auth/admin/restore', { confirm: RESTORE_WORD, filename: text(f['filename']) }), this.i18n.t('sa.bk.restored'))) {
      this.target.set(null);
      await this.load();
    }
  }
}
