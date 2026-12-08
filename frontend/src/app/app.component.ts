import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, type WritableSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EMPTY, expand, forkJoin, reduce, type Subscription } from 'rxjs';

interface Customer {
  id: number;
  name: string;
  email: string;
}

interface Product {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

interface Bill {
  id: number;
  paidAt: string | null;
  customer: Customer;
  productItems: {
    id: number;
    product: Product;
    quantity: number;
    unitPrice: number;
  }[];
}

interface BillLine {
  productId: string;
  quantity: number | null;
}

interface Page {
  number: number;
  totalPages: number;
}

interface HalCollection<T> {
  _embedded?: Record<string, T[]>;
  page?: Page;
}

type RequestState<T> =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

interface ListPage<T> {
  items: T[];
  page?: Page;
}

type Tab = 'customers' | 'products' | 'bills';
type ListTab = Exclude<Tab, 'bills'>;

const apiUnavailable = 'API indisponible.';
const billsUrl = '/api/BILLING-SERVICE/bills';

@Component({
  selector: 'app-root',
  imports: [DecimalPipe, FormsModule, NgTemplateOutlet],
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly http = inject(HttpClient);
  private readonly listRequests: Partial<Record<ListTab, Subscription>> = {};

  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'customers', label: 'Clients' },
    { id: 'products', label: 'Produits' },
    { id: 'bills', label: 'Factures' },
  ];
  protected readonly activeTab = signal<Tab>('bills');
  protected readonly customers = signal<RequestState<ListPage<Customer>>>({ status: 'idle' });
  protected readonly products = signal<RequestState<ListPage<Product>>>({ status: 'idle' });
  protected readonly bill = signal<RequestState<Bill>>({ status: 'idle' });
  protected readonly customerSave = signal<RequestState<string>>({ status: 'idle' });
  protected readonly productSave = signal<RequestState<string>>({ status: 'idle' });
  protected readonly billSave = signal<RequestState<string>>({ status: 'idle' });
  protected readonly payment = signal<RequestState<string>>({ status: 'idle' });
  protected readonly billOptions = signal<RequestState<{ customers: Customer[]; products: Product[] }>>({ status: 'idle' });
  protected readonly billBusy = computed(() =>
    [this.bill(), this.billSave(), this.payment()].some(({ status }) => status === 'loading'),
  );
  protected readonly billTotal = computed(() => {
    const result = this.bill();
    return result.status === 'ready'
      ? result.data.productItems.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
      : 0;
  });

  protected billId = '';
  protected customerForm = { name: '', email: '' };
  protected productForm = { name: '', price: null as number | null, quantity: null as number | null };
  protected showBillForm = false;
  protected selectedCustomer: number | null = null;
  protected billLines: BillLine[] = [{ productId: '', quantity: 1 }];

  protected selectTab(tab: Tab): void {
    this.activeTab.set(tab);
    if (tab !== 'bills') {
      const { status } = this[tab]();
      if (status === 'idle' || status === 'error') {
        this.loadPage(tab, 0);
      }
    }
  }

  protected loadPage(tab: ListTab, page: number): void {
    if (tab === 'customers') {
      this.loadCollection(tab, page, this.customers);
    } else {
      this.loadCollection(tab, page, this.products);
    }
  }

  protected searchBill(): void {
    if (this.billBusy()) return;

    const id = this.billId.trim();
    if (!/^0*[1-9][0-9]*$/.test(id) || BigInt(id) > 9223372036854775807n) {
      this.bill.set({ status: 'error', message: 'Saisissez un identifiant de facture valide.' });
      return;
    }

    this.payment.set({ status: 'idle' });
    this.billSave.set({ status: 'idle' });
    this.bill.set({ status: 'loading' });
    this.http.get<Bill>(`${billsUrl}/${BigInt(id)}`, { timeout: 10000 }).subscribe({
      next: (data) => this.bill.set({ status: 'ready', data }),
      error: (error: HttpErrorResponse) => this.bill.set({
        status: 'error',
        message: error.status === 404 ? 'Facture introuvable.' : apiUnavailable,
      }),
    });
  }

  protected saveCustomer(): void {
    if (this.customerSave().status === 'loading') return;
    const name = this.customerForm.name.trim();
    const email = this.customerForm.email.trim();
    if (!name || !email) {
      this.customerSave.set({ status: 'error', message: 'Renseignez le nom et l’e-mail.' });
      return;
    }
    this.saveResource('customers', { name, email }, this.customerSave, 'Client créé.', () => {
      this.customerForm = { name: '', email: '' };
    });
  }

  protected saveProduct(): void {
    if (this.productSave().status === 'loading') return;
    const name = this.productForm.name.trim();
    const { price, quantity } = this.productForm;
    if (!name || price === null || !Number.isFinite(price) || price < 0
        || quantity === null || !Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) {
      this.productSave.set({ status: 'error', message: 'Renseignez un nom, un prix et un stock valides.' });
      return;
    }
    this.saveResource('products', { name, price, quantity }, this.productSave, 'Produit créé.', () => {
      this.productForm = { name: '', price: null, quantity: null };
    });
  }

  protected toggleBillForm(): void {
    this.showBillForm = !this.showBillForm;
    if (this.showBillForm) this.loadBillOptions();
  }

  protected loadBillOptions(): void {
    if (this.billOptions().status === 'loading') return;
    this.billOptions.set({ status: 'loading' });
    forkJoin({
      customers: this.getAll<Customer>('customers'),
      products: this.getAll<Product>('products'),
    }).subscribe({
      next: (data) => this.billOptions.set({ status: 'ready', data }),
      error: () => this.billOptions.set({ status: 'error', message: apiUnavailable }),
    });
  }

  protected addBillLine(): void {
    this.billLines = [...this.billLines, { productId: '', quantity: 1 }];
  }

  protected removeBillLine(index: number): void {
    this.billLines = this.billLines.filter((_, position) => position !== index);
  }

  protected saveBill(): void {
    if (this.billBusy()) return;
    if (!this.selectedCustomer || this.billLines.some(({ productId, quantity }) =>
      !productId || quantity === null || !Number.isInteger(quantity) || quantity <= 0 || quantity > 2147483647)) {
      this.billSave.set({ status: 'error', message: 'Choisissez un client et renseignez chaque ligne.' });
      return;
    }
    if (new Set(this.billLines.map(({ productId }) => productId)).size !== this.billLines.length) {
      this.billSave.set({ status: 'error', message: 'Choisissez un produit différent pour chaque ligne.' });
      return;
    }

    this.billSave.set({ status: 'loading' });
    this.http.post<Bill>(billsUrl, { customerId: this.selectedCustomer, items: this.billLines }, { timeout: 10000 }).subscribe({
      next: (data) => {
        this.bill.set({ status: 'ready', data });
        this.billId = String(data.id);
        this.billSave.set({ status: 'ready', data: 'Facture créée.' });
        this.payment.set({ status: 'idle' });
        this.showBillForm = false;
        this.selectedCustomer = null;
        this.billLines = [{ productId: '', quantity: 1 }];
      },
      error: (error: HttpErrorResponse) => {
        const messages: Record<number, string> = {
          400: 'Vérifiez les lignes de la facture.',
          409: 'Quantité supérieure au stock disponible.',
          422: 'Client ou produit introuvable.',
        };
        this.billSave.set({ status: 'error', message: messages[error.status] ?? apiUnavailable });
      },
    });
  }

  protected payBill(): void {
    const result = this.bill();
    if (this.billBusy() || result.status !== 'ready' || result.data.paidAt) return;

    this.payment.set({ status: 'loading' });
    this.http.post<{ paidAt: string }>(`${billsUrl}/${result.data.id}/payments`, {}, { timeout: 10000 }).subscribe({
      next: ({ paidAt }) => {
        this.bill.set({ status: 'ready', data: { ...result.data, paidAt } });
        this.payment.set({ status: 'ready', data: 'Paiement de démonstration enregistré.' });
      },
      error: (error: HttpErrorResponse) => this.payment.set({
        status: 'error',
        message: error.status === 404 ? 'Facture introuvable.' : apiUnavailable,
      }),
    });
  }

  private saveResource(
    resource: ListTab,
    data: object,
    state: WritableSignal<RequestState<string>>,
    message: string,
    reset: () => void,
  ): void {
    state.set({ status: 'loading' });
    this.http.post(`/api/${resource}`, data, { timeout: 10000 }).subscribe({
      next: () => {
        reset();
        state.set({ status: 'ready', data: message });
        this.loadPage(resource, 0);
      },
      error: (error: HttpErrorResponse) => state.set({
        status: 'error',
        message: error.status === 400 ? 'Vérifiez les champs saisis.' : apiUnavailable,
      }),
    });
  }

  private loadCollection<T>(
    resource: ListTab,
    page: number,
    state: WritableSignal<RequestState<ListPage<T>>>,
  ): void {
    this.listRequests[resource]?.unsubscribe();
    state.set({ status: 'loading' });
    this.listRequests[resource] = this.getPage<T>(resource, page).subscribe({
      next: (data) => state.set({
        status: 'ready',
        data: { items: data._embedded?.[resource] ?? [], page: data.page },
      }),
      error: () => state.set({ status: 'error', message: apiUnavailable }),
    });
  }

  private getPage<T>(resource: ListTab, page: number) {
    return this.http.get<HalCollection<T>>(`/api/${resource}`, {
      headers: { Accept: 'application/hal+json' },
      params: { page },
      timeout: 10000,
    });
  }

  private getAll<T>(resource: ListTab) {
    return this.getPage<T>(resource, 0).pipe(
      expand(({ page }) => page && page.number + 1 < page.totalPages
        ? this.getPage<T>(resource, page.number + 1)
        : EMPTY),
      reduce((items, data) => items.concat(data._embedded?.[resource] ?? []), [] as T[]),
    );
  }
}
