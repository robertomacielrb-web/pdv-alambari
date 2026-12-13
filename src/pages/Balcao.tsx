import React, { useState, useEffect } from "react";
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  increment,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType, getNextPassword } from "../firebase";
import {
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  CheckCircle,
  Printer,
  Banknote,
  CreditCard,
  QrCode,
  Search,
  Filter,
  Wallet,
  Scale,
  Flame,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { format } from "date-fns";
import { executePrint } from "../lib/printHelper";
import WeightModal, { formatKg, parseItemQuantity } from "../components/WeightModal";
import ImportChurrascoModal, { ImportedCartItem } from "../components/ImportChurrascoModal";

interface Product {
  id: string;
  name: string;
  price: number;
  category: string;
  unit?: 'unidade' | 'kg';
  stock?: number;
}

interface CartItem extends Product {
  quantity: number;
  unit?: 'unidade' | 'kg';
  observation?: string;
}

interface CashierSession {
  id: string;
  status: string;
}

export default function Balcao() {
  const [products, setProducts] = useState<Product[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [currentSession, setCurrentSession] = useState<CashierSession | null>(
    null,
  );
  const [lastPassword, setLastPassword] = useState<number | null>(null);
  const [lastOrder, setLastOrder] = useState<any | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<
    "dinheiro" | "cartao" | "pix" | "multiplo"
  >("dinheiro");
  const [splitPayments, setSplitPayments] = useState({ dinheiro: "", cartao: "", pix: "" });
  const [discount, setDiscount] = useState<number | "">("");
  const [customerName, setCustomerName] = useState("");
  const [observations, setObservations] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [isProcessing, setIsProcessing] = useState(false);

  // Weight / Kilo modal state
  const [weighingProduct, setWeighingProduct] = useState<Product | null>(null);
  const [isWeighModalOpen, setIsWeighModalOpen] = useState(false);
  const [weighingCartItem, setWeighingCartItem] = useState<CartItem | null>(null);

  // Churrasco integration state
  const [isImportChurrascoOpen, setIsImportChurrascoOpen] = useState(false);
  const [churrascoBanner, setChurrascoBanner] = useState<string | null>(null);

  useEffect(() => {
    // Get open cashier session
    const qSession = query(
      collection(db, "cashierSessions"),
      where("status", "==", "open"),
    );
    const unsubSession = onSnapshot(qSession, (snapshot) => {
      if (!snapshot.empty) {
        setCurrentSession({ id: snapshot.docs[0].id, status: "open" });
      } else {
        setCurrentSession(null);
      }
    });

    // Get products
    const unsubProducts = onSnapshot(collection(db, "products"), (snapshot) => {
      const prods: Product[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        if (data.erpOnly) return; // Do not show ERP-only products here
        const normalizedCategory = data.category
          ? data.category.trim()
          : "";
        prods.push({
          id: doc.id,
          ...data,
          category: normalizedCategory,
          unit: data.unit || 'unidade',
        } as Product);
      });
      setProducts(prods);
    });

    return () => {
      unsubSession();
      unsubProducts();
    };
  }, []);

  // Check for transferred Churrasco Quote in sessionStorage on mount
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem('churrasco_to_balcao');
      if (stored) {
        const data = JSON.parse(stored);
        sessionStorage.removeItem('churrasco_to_balcao');
        const itemsToLoad: CartItem[] = [];
        if (data.meats) itemsToLoad.push(...data.meats);
        if (data.sides) itemsToLoad.push(...data.sides);
        if (data.drinks) itemsToLoad.push(...data.drinks);
        if (data.services) itemsToLoad.push(...data.services);

        if (itemsToLoad.length > 0) {
          setCart(itemsToLoad);
          if (data.clientName) setCustomerName(data.clientName);
          if (data.discount) setDiscount(data.discount);
          setChurrascoBanner(`Orçamento de Churrasco de "${data.clientName || 'Cliente'}" importado com sucesso! (${itemsToLoad.length} itens)`);
          setTimeout(() => setChurrascoBanner(null), 8000);
          setStep(2);
        }
      }
    } catch (e) {
      console.error('Error loading transferred churrasco quote:', e);
    }
  }, []);

  const handleImportChurrascoItems = (importedItems: ImportedCartItem[], clientNameFromQuote?: string, discountFromQuote?: number) => {
    setCart((prev) => {
      return [...prev, ...importedItems];
    });
    if (clientNameFromQuote && !customerName) {
      setCustomerName(clientNameFromQuote);
    }
    if (discountFromQuote && !discount) {
      setDiscount(discountFromQuote);
    }
    setChurrascoBanner(`Itens do Churrasco adicionados ao pedido com sucesso! (${importedItems.length} itens)`);
    setTimeout(() => setChurrascoBanner(null), 6000);
    setStep(2);
  };

  // Toledo / Elgin Barcode parsing for scale barcodes: starts with 2
  const handleBarcodeOrSearchChange = (val: string) => {
    setSearchTerm(val);
    const clean = val.trim();
    if (clean.length === 12 || clean.length === 13) {
      if (clean.startsWith('2')) {
        const prodCode = clean.substring(1, 6);
        const valuePart = parseInt(clean.substring(6, 11), 10);
        const matched = products.find(p => p.id === prodCode || p.id.endsWith(prodCode) || (p as any).barcode === clean || (p as any).code === prodCode);
        if (matched) {
          const isWeight = matched.unit === 'kg';
          const qty = isWeight ? valuePart / 1000 : 1;
          addToCart(matched, qty);
          setSearchTerm('');
        }
      }
    }
  };

  const groupedProducts = React.useMemo(() => {
    const filtered = products.filter((p) => {
      const matchesSearch = p.name
        .toLowerCase()
        .includes(searchTerm.toLowerCase());
      const matchesCategory =
        selectedCategory === "all" || p.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });

    return filtered.reduce(
      (acc, product) => {
        if (!acc[product.category]) {
          acc[product.category] = [];
        }
        acc[product.category].push(product);
        return acc;
      },
      {} as Record<string, Product[]>,
    );
  }, [products, searchTerm, selectedCategory]);

  const categories = React.useMemo(() => ["all", ...Array.from(new Set(products.map((p) => p.category)))], [products]);

  const [addedItemName, setAddedItemName] = useState<string | null>(null);

  const openWeighModalForCartItem = (item: CartItem) => {
    const prod = products.find(p => p.id === item.id) || {
      id: item.id,
      name: item.name,
      price: item.price,
      category: item.category || 'Carnes / Defumados',
      unit: 'kg'
    };
    setWeighingProduct(prod);
    setWeighingCartItem(item);
    setIsWeighModalOpen(true);
  };

  const handleConfirmWeight = (weightKg: number, obs: string) => {
    if (!weighingProduct) return;
    setCart((prev) => {
      const existing = prev.find((item) => item.id === weighingProduct.id);
      if (existing) {
        return prev.map((item) =>
          item.id === weighingProduct.id
            ? {
                ...item,
                quantity: weightKg,
                unit: 'kg',
                observation: obs !== undefined && obs !== '' ? obs : item.observation,
              }
            : item
        );
      }
      return [
        ...prev,
        {
          ...weighingProduct,
          quantity: weightKg,
          unit: 'kg',
          observation: obs || '',
        },
      ];
    });
    setIsWeighModalOpen(false);
    setWeighingProduct(null);
    setWeighingCartItem(null);
    setAddedItemName(`${weighingProduct.name} (${formatKg(weightKg)})`);
    setTimeout(() => setAddedItemName(null), 1500);
  };

  const addToCart = (product: Product, customQty?: number, customObs?: string) => {
    if (product.unit === 'kg' && customQty === undefined) {
      const existing = cart.find((item) => item.id === product.id);
      setWeighingProduct(product);
      setWeighingCartItem(existing || null);
      setIsWeighModalOpen(true);
      return;
    }

    const qtyToAdd = customQty !== undefined ? customQty : 1;
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.id === product.id
            ? {
                ...item,
                quantity: product.unit === 'kg' && customQty !== undefined ? customQty : Number(item.quantity) + qtyToAdd,
                observation: customObs !== undefined ? customObs : (item.observation || ''),
              }
            : item,
        );
      }
      return [
        ...prev,
        {
          ...product,
          unit: product.unit || 'unidade',
          quantity: qtyToAdd,
          observation: customObs || "",
        },
      ];
    });

    setAddedItemName(product.name);
    setTimeout(() => {
      setAddedItemName(null);
    }, 1500);
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id === id) {
            const isKg = item.unit === 'kg';
            const stepVal = isKg ? (delta > 0 ? 0.05 : -0.05) : delta;
            const newQ = Math.round((Number(item.quantity) + stepVal) * 1000) / 1000;
            return newQ > 0 ? { ...item, quantity: newQ } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const updateObservation = (id: string, obs: string) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          return { ...item, observation: obs };
        }
        return item;
      }),
    );
  };

  const parsedPrice = (val: any) => {
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
      let cleaned = val.replace(/[^\d.,]/g, '');
      if (cleaned.includes('.') && cleaned.includes(',')) {
         cleaned = cleaned.replace(/\./g, '');
         cleaned = cleaned.replace(',', '.');
      } else if (cleaned.includes(',')) {
         cleaned = cleaned.replace(',', '.');
      }
      return parseFloat(cleaned) || 0;
    }
    return 0;
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const subtotal = cart.reduce((sum, item) => sum + parsedPrice(item.price) * parseItemQuantity(item.quantity), 0);
  const total = Math.max(0, subtotal - (Number(discount) || 0));

  const totalKg = cart
    .filter((item) => item.unit === "kg")
    .reduce((sum, item) => sum + parseItemQuantity(item.quantity), 0);

  const handlePrint = (order: any) => {
    const itemsHtml = order.items
      .map(
        (item: any) => {
          const isKg = item.unit === 'kg';
          const qtyText = isKg ? `${Number(item.quantity).toFixed(3).replace('.', ',')} kg` : `${item.quantity}x`;
          const subTotalText = (parsedPrice(item.price) * item.quantity).toFixed(2).replace('.', ',');
          return `
      <tr>
        <td style="padding: 5px 0;">
          ${item.name} (${qtyText})
          ${isKg ? `<br><small style="font-size: 10px; color: #555;">R$ ${parsedPrice(item.price).toFixed(2).replace('.', ',')}/kg</small>` : ''}
          ${item.observation ? `<br><small style="font-size: 10px; font-style: italic;">Obs: ${item.observation}</small>` : ""}
        </td>
        <td style="text-align: right; padding: 5px 0;">R$ ${subTotalText}</td>
      </tr>
    `;
        }
      )
      .join("");

    const productionItemsHtml = order.items
      .map(
        (item: any) => {
          const isKg = item.unit === 'kg';
          const qtyText = isKg ? `${Number(item.quantity).toFixed(3).replace('.', ',')} kg` : `${item.quantity}x`;
          return `
      <tr>
        <td style="padding: 10px 0; border-bottom: 1px dotted #000;">
          <strong>${qtyText}</strong> ${item.name}
          ${item.observation ? `<br><span style="font-size: 14px; font-weight: bold; display: block; margin-top: 5px; padding: 3px; border: 1px solid #000;">Obs: ${item.observation}</span>` : ""}
        </td>
      </tr>
    `;
        }
      )
      .join("");

    const content = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Pedido #${order.password}</title>
          <style>
            html, body { margin: 0; padding: 0; box-sizing: border-box; }
            body { font-family: 'Courier New', Courier, monospace; width: 100%; max-width: 80mm; margin: 0 auto; padding: 10px; font-size: 13px; font-weight: bold; overflow-y: auto; overflow-x: hidden; min-height: 100vh; }
            .header { text-align: center; border-bottom: 1px dashed #000; padding-bottom: 10px; margin-bottom: 10px; }
            .footer { text-align: center; border-top: 1px dashed #000; padding-top: 10px; margin-top: 10px; }
            table { width: 100%; border-collapse: collapse; }
            .total { font-weight: bold; font-size: 14px; margin-top: 10px; display: flex; justify-content: space-between; }
            .cut-line { border-top: 1px dashed #000; margin: 30px 0; position: relative; text-align: center; }
            .cut-line span { background: #fff; padding: 0 5px; position: absolute; top: -10px; left: 50%; transform: translateX(-50%); font-size: 10px; }
            .receipt-type { text-align: center; font-weight: bold; font-size: 14px; margin-bottom: 10px; padding: 5px; border: 1px solid #000; }
            
            .no-print { display: flex; justify-content: space-between; margin-bottom: 15px; padding: 10px; background: #f3f4f6; border-radius: 8px; position: sticky; top: 0; z-index: 100; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }
            .btn { flex: 1; padding: 12px 10px; margin: 0 5px; border: none; border-radius: 4px; font-weight: bold; cursor: pointer; text-align: center; font-size: 14px; }
            .btn-print { background: #10b981; color: white; }
            .btn-close { background: #ef4444; color: white; }
            
            @media print { 
              @page { margin: 0; margin-top: 2mm; margin-bottom: 2mm; }
              .no-print { display: none !important; }
              body { width: 100%; max-width: none; overflow: visible; padding: 0; margin: 0; }
              html, body { height: auto; }
              .page-break { page-break-after: always; }
            }
          </style>
        </head>
        <body>
          <div class="no-print">
            <button class="btn btn-close" onclick="window.close()">Fechar</button>
            <button class="btn btn-print" onclick="window.print()">🖨️ Imprimir</button>
          </div>

          <!-- VIA DO CLIENTE -->
          <div class="receipt-type">VIA DO CLIENTE</div>
          <div class="header">
            <h2 style="margin: 0;">PDV ALAMBARI DEFUMADOS</h2>
            <p style="margin: 5px 0;">Data: ${format(new Date(order.closedAt), "dd/MM/yyyy HH:mm")}</p>
            <h1 style="margin: 10px 0;">SENHA: ${order.password}</h1>
            ${order.customerName ? `<p style="margin: 5px 0; font-size: 14px;">CLIENTE: ${order.customerName}</p>` : ""}
            ${order.observations ? `<p style="margin: 5px 0; font-weight: bold;">OBS: ${order.observations}</p>` : ""}
          </div>
          <table>
            <thead>
              <tr>
                <th style="text-align: left; border-bottom: 1px solid #000;">Item</th>
                <th style="text-align: right; border-bottom: 1px solid #000;">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>
          ${order.discount && order.discount > 0 ? `
          <div class="total" style="font-weight: normal;">
            <span>Subtotal:</span>
            <span>R$ ${(order.total + order.discount).toFixed(2).replace(".", ",")}</span>
          </div>
          <div class="total" style="font-weight: normal;">
            <span>Desconto:</span>
            <span>- R$ ${order.discount.toFixed(2).replace(".", ",")}</span>
          </div>
          ` : ""}
          <div class="total">
            <span>TOTAL:</span>
            <span>R$ ${order.total.toFixed(2).replace(".", ",")}</span>
          </div>
          <p style="margin: 5px 0;">Pagamento: ${(order.splitPayments && order.splitPayments.length > 0) ? order.splitPayments.map((sp: any) => `${sp.method.toUpperCase()} (R$ ${Number(sp.amount).toFixed(2).replace(".", ",")})`).join(" + ") : (order.paymentMethod || "").toUpperCase()}</p>
          <div class="footer">
            <p>Obrigado pela preferência!</p>
          </div>

          <div class="cut-line page-break"><span>✂-----------------------</span></div>

          <!-- VIA DA PRODUÇÃO -->
          <div class="receipt-type">VIA DA PRODUÇÃO</div>
          <div class="header">
            <h1 style="margin: 10px 0; font-size: 32px;">SENHA: ${order.password}</h1>
            <p style="margin: 5px 0;">Data: ${format(new Date(order.closedAt), "dd/MM/yyyy HH:mm")}</p>
            ${order.customerName ? `<p style="margin: 5px 0; font-size: 16px; font-weight: bold;">CLIENTE: ${order.customerName}</p>` : ""}
            ${order.observations ? `<p style="margin: 5px 0; font-size: 16px; font-weight: bold; border: 2px solid #000; padding: 5px;">OBS GERAL: ${order.observations}</p>` : ""}
          </div>
          <table>
            <thead>
              <tr>
                <th style="text-align: left; border-bottom: 2px solid #000; font-size: 16px;">Itens</th>
              </tr>
            </thead>
            <tbody style="font-size: 16px;">
              ${productionItemsHtml}
            </tbody>
          </table>

          <script>
            // Dispara a impressão aguardando um pequeno tempo para carregar CSS
            setTimeout(() => { 
                window.print(); 
                setTimeout(() => { window.close(); }, 500);
            }, 300);
          </script>
        </body>
      </html>
    `;

    executePrint(order, content);
  };

  const handleCheckout = async () => {
    if (!currentSession) {
      alert("Abra o caixa primeiro!");
      return;
    }
    if (cart.length === 0 || isProcessing) return;

    let finalSplitPayments = undefined;
    if (paymentMethod === "multiplo") {
      const dinheiroVal = Number(splitPayments.dinheiro) || 0;
      const cartaoVal = Number(splitPayments.cartao) || 0;
      const pixVal = Number(splitPayments.pix) || 0;
      const totalSplit = dinheiroVal + cartaoVal + pixVal;
      if (Math.abs(totalSplit - Number(total)) > 0.01) {
         alert(`A soma dos pagamentos (R$ ${totalSplit.toFixed(2).replace('.', ',')}) não confere com o total (R$ ${Number(total).toFixed(2).replace('.', ',')}).`);
         return;
      }
      finalSplitPayments = [];
      if (dinheiroVal > 0) finalSplitPayments.push({ method: "dinheiro", amount: dinheiroVal });
      if (cartaoVal > 0) finalSplitPayments.push({ method: "cartao", amount: cartaoVal });
      if (pixVal > 0) finalSplitPayments.push({ method: "pix", amount: pixVal });
    }

    setIsProcessing(true);
    try {
      const password = await getNextPassword(currentSession.id);

      const orderData = {
        type: "balcao",
        status: "closed",
        items: cart.map((item) => ({
          productId: item.id || "unknown",
          name: item.name || "Produto",
          price: parsedPrice(item.price),
          quantity: Number(item.quantity) || 1,
          unit: item.unit || "unidade",
          observation: item.observation || "",
          productionStatus: "pending",
        })),
        total: Number(total) || 0,
        discount: Number(discount) || 0,
        paymentMethod: paymentMethod || "dinheiro",
        splitPayments: finalSplitPayments || [],
        customerName,
        observations,
        createdAt: new Date().toISOString(),
        closedAt: new Date().toISOString(),
        password: password || 0,
        cashierId: currentSession.id || "unknown",
      };

      await addDoc(collection(db, "orders"), orderData);

      // Update cashier session total
      await updateDoc(doc(db, "cashierSessions", currentSession.id), {
        totalSales: increment(Number(total) || 0),
      });

      handlePrint(orderData);
      setLastOrder(orderData);
      setLastPassword(password);
      setCart([]);
      setCustomerName("");
      setObservations("");
      setDiscount("");
      setSplitPayments({ dinheiro: "", cartao: "", pix: "" });
      setStep(1);
    } catch (error: any) {
      alert(
        "Erro ao finalizar venda: " +
          (error.message || "Verifique os dados e tente novamente."),
      );
      handleFirestoreError(error, OperationType.CREATE, "orders");
    } finally {
      setIsProcessing(false);
    }
  };

  if (!currentSession) {
    return (
      <div className="text-center py-12">
        <h2 className="text-2xl font-bold text-gray-800 mb-2">Caixa Fechado</h2>
        <p className="text-gray-600">
          Você precisa abrir o caixa para realizar vendas.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] relative">
      {/* Step 1: Products List */}
      {step === 1 && (
        <div className="flex-1 bg-white rounded-lg shadow overflow-hidden flex flex-col">
          <div className="p-4 border-b bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-xl font-bold text-gray-800">
              Selecione os Produtos
            </h2>

            <div className="flex flex-1 sm:max-w-lg gap-2 items-center">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search className="h-4 w-4 text-gray-400" />
                </div>
                <input
                  type="text"
                  placeholder="Buscar produto ou bipar etiqueta da balança..."
                  value={searchTerm}
                  onChange={(e) => handleBarcodeOrSearchChange(e.target.value)}
                  className="pl-9 w-full rounded-lg border-2 border-gray-200 p-2 text-sm focus:border-red-500 outline-none transition-all"
                />
              </div>

              {/* Import / Paste Churrasco button */}
              <button
                type="button"
                onClick={() => setIsImportChurrascoOpen(true)}
                className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold px-3 py-2 rounded-xl text-xs sm:text-sm flex items-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                title="Importar orçamentos salvos ou colar texto de proposta de churrasco"
              >
                <Flame className="w-4 h-4 text-amber-700" />
                <span className="hidden sm:inline">Importar / Colar</span> Churrasco
              </button>
            </div>

            {cart.length > 0 && (
              <span className="bg-red-100 text-red-800 text-sm font-bold px-3 py-1 rounded-full whitespace-nowrap self-start sm:self-center">
                {cart.length} {cart.length === 1 ? 'item' : 'itens'}
                {totalKg > 0 && ` (${totalKg.toFixed(3).replace(".", ",")} kg)`}
              </span>
            )}
          </div>

          {/* Churrasco Transferred Banner */}
          {churrascoBanner && (
            <div className="bg-emerald-50 border-b border-emerald-300 text-emerald-900 px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center justify-between animate-fadeIn">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-emerald-600" />
                <span>{churrascoBanner}</span>
              </div>
              <button onClick={() => setChurrascoBanner(null)} className="text-emerald-700 hover:text-emerald-950 p-1 cursor-pointer font-bold">
                ✕
              </button>
            </div>
          )}

          <div className="bg-white border-b overflow-x-auto scrollbar-thin flex p-3 gap-2 whitespace-nowrap shrink-0">
            {categories.map((cat, idx) => (
              <button
                key={idx}
                onClick={() => setSelectedCategory(cat)}
                className={`px-5 py-2 rounded-full font-bold text-sm transition-all focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 ${
                  selectedCategory === cat
                    ? "bg-red-600 text-white shadow-md"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {cat === "all" ? "Todas Categorias" : cat}
              </button>
            ))}
          </div>

          <div className="p-4 overflow-y-auto flex-1 content-start pb-24">
            {Object.entries(groupedProducts).length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                Nenhum produto cadastrado ou encontrado.
              </div>
            ) : (
              Object.keys(groupedProducts)
                .sort()
                .map((category) => (
                  <div key={category} className="mb-6">
                    <h3 className="font-bold text-gray-700 mb-3 border-b-2 border-gray-100 pb-2 flex items-center">
                      <span className="bg-gray-100 text-gray-600 px-3 py-1 rounded-full text-sm mr-2">
                        {category}
                      </span>
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                      {groupedProducts[category]
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((product, index) => {
                          const cartItem = cart.find(
                            (item) => item.id === product.id,
                          );
                          const isKg = product.unit === 'kg';
                          return (
                            <motion.button
                              whileTap={{ scale: 0.95 }}
                              key={`prod-${product.id}-${index}`}
                              onClick={() => addToCart(product)}
                              className={`relative border rounded-xl p-4 text-left transition-all bg-white flex flex-col h-full group overflow-hidden ${
                                isKg ? "hover:border-amber-500 hover:shadow-lg" : "hover:border-red-500 hover:shadow-lg"
                              }`}
                            >
                              <div className={`absolute top-0 left-0 w-full h-1 transition-colors ${
                                isKg ? "bg-amber-200 group-hover:bg-amber-500" : "bg-red-100 group-hover:bg-red-500"
                              }`}></div>

                              <div className="flex items-center justify-between gap-1 mb-1.5">
                                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
                                  isKg 
                                    ? "bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1"
                                    : "bg-gray-100 text-gray-700"
                                }`}>
                                  {isKg ? "⚖️ Cobrança por Kg" : "Unidade"}
                                </span>
                                {cartItem && (
                                  <span className={`text-white text-xs font-black px-2 py-0.5 rounded-full shadow-xs ${
                                    isKg ? "bg-amber-600" : "bg-red-600"
                                  }`}>
                                    {isKg
                                      ? `${Number(cartItem.quantity).toFixed(3).replace(".", ",")} kg`
                                      : `${cartItem.quantity} un`}
                                  </span>
                                )}
                              </div>

                              <span className="font-bold text-gray-800 flex-1 text-base sm:text-lg leading-tight mb-2">
                                {product.name}
                              </span>

                              <div className="flex items-baseline justify-between mt-auto pt-2 border-t border-gray-100">
                                <span className="text-red-600 font-black text-lg">
                                  R${" "}
                                  {parsedPrice(product.price).toFixed(2).replace(".", ",")}
                                  <span className="text-xs text-gray-500 font-bold ml-1">
                                    {isKg ? "/ kg" : "/ un"}
                                  </span>
                                </span>
                                {isKg && (
                                  <span className="text-[11px] text-amber-700 font-extrabold flex items-center gap-0.5">
                                    <Scale className="w-3.5 h-3.5" />
                                    Pesar
                                  </span>
                                )}
                              </div>
                            </motion.button>
                          );
                        })}
                    </div>
                  </div>
                ))
            )}
          </div>

          <AnimatePresence>
            {addedItemName && (
              <motion.div
                initial={{ opacity: 0, y: 50 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 50 }}
                className="fixed bottom-24 left-1/2 transform -translate-x-1/2 bg-green-600 text-white px-6 py-3 rounded-full font-bold shadow-lg z-50 whitespace-nowrap"
              >
                {addedItemName} adicionado!
              </motion.div>
            )}
          </AnimatePresence>

          {/* Floating Next Step Button */}
          {cart.length > 0 && (
            <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2 w-full max-w-md px-4">
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={() => setStep(2)}
                className="w-full bg-red-600 text-white py-4 rounded-xl font-bold text-lg shadow-xl hover:bg-red-700 hover:shadow-2xl transition-all flex items-center justify-between px-6"
              >
                <div className="flex items-center">
                  <ShoppingCart className="w-6 h-6 mr-3" />
                  <span>Ver Carrinho</span>
                </div>
                <span>R$ {total.toFixed(2).replace(".", ",")}</span>
              </motion.button>
            </div>
          )}
        </div>
      )}

      {/* Step 2: Cart & Checkout */}
      {step === 2 && (
        <div className="flex-1 bg-white rounded-lg shadow flex flex-col max-w-2xl mx-auto w-full">
          <div className="p-4 border-b bg-gray-50 flex items-center justify-between">
            <div className="flex items-center">
              <button
                onClick={() => setStep(1)}
                className="mr-4 text-gray-500 hover:text-gray-800"
              >
                ← Voltar
              </button>
              <h2 className="text-xl font-bold text-gray-800 flex items-center">
                <ShoppingCart className="w-6 h-6 mr-2" />
                Revisar Pedido
              </h2>
            </div>
            <span className="bg-red-100 text-red-800 text-sm font-bold px-3 py-1 rounded-full">
              {cart.reduce((acc, item) => acc + item.quantity, 0)} itens
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="space-y-4 mb-8">
              {cart.length === 0 ? (
                <div className="text-center text-gray-500 py-12">
                  O carrinho está vazio.
                  <button
                    onClick={() => setStep(1)}
                    className="block mx-auto mt-4 text-red-600 font-bold"
                  >
                    Adicionar Produtos
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {/* Grid header (visible only on md/lg screens) */}
                  <div className="hidden md:grid md:grid-cols-12 gap-4 pb-2 border-b border-gray-200 px-2 font-bold text-gray-500 text-xs uppercase tracking-wider">
                    <div className="col-span-5 lg:col-span-6">Produto</div>
                    <div className="col-span-3 lg:col-span-2 text-center">Quant.</div>
                    <div className="col-span-2 text-right">Preço Un.</div>
                    <div className="col-span-2 text-right">Subtotal</div>
                  </div>

                  <AnimatePresence mode="popLayout">
                    {cart.map((item) => (
                      <motion.div
                        layout
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
                        transition={{ type: "spring", stiffness: 300, damping: 25 }}
                        key={item.id}
                        className="flex flex-col md:grid md:grid-cols-12 gap-3 md:gap-4 items-start md:items-center bg-white border border-gray-200 md:border-b-gray-100 md:border-x-0 md:border-t-0 rounded-xl md:rounded-none p-4 md:p-2 shadow-sm md:shadow-none"
                      >
                      {/* Name and Observation */}
                      <div className="col-span-5 lg:col-span-6 w-full flex flex-col gap-2">
                        <div className="flex justify-between md:hidden w-full mb-1">
                           <span className="text-gray-500 text-xs font-bold uppercase tracking-wider">Produto</span>
                           <button
                              onClick={() => removeFromCart(item.id)}
                              className="text-red-500 bg-red-50 hover:bg-red-100 p-1.5 px-3 rounded-lg flex items-center gap-1 text-xs font-bold"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remover
                            </button>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold text-gray-800 text-base leading-tight flex items-center gap-2">
                            {item.name}
                            <button
                              onClick={() => removeFromCart(item.id)}
                              className="hidden md:flex text-red-400 hover:text-red-600 p-1.5 rounded-lg transition-colors border border-transparent hover:border-red-100 hover:bg-red-50 cursor-pointer"
                              title="Remover"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </p>
                          {item.unit === 'kg' && (
                            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                              ⚖️ Por Quilo
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="Observação (opcional)"
                          value={item.observation || ""}
                          onChange={(e) =>
                            updateObservation(item.id, e.target.value)
                          }
                          className="w-full text-xs md:text-sm bg-gray-50 border border-gray-200 rounded-lg p-2 focus:ring-2 focus:ring-red-500 transition-colors outline-none h-8 md:h-9"
                        />
                      </div>

                      {/* Quantity */}
                      <div className="col-span-3 lg:col-span-2 w-full flex flex-col md:flex-row md:items-center md:justify-center">
                        <div className="md:hidden text-gray-500 text-xs font-bold uppercase tracking-wider mb-1">Quantidade</div>
                        <div className="flex flex-col items-center gap-1.5">
                          <div className="flex items-center space-x-1 sm:space-x-2 bg-gray-100 p-1 md:p-1.5 rounded-lg border border-gray-200 w-auto self-start md:self-auto">
                            <button
                              onClick={() => updateQuantity(item.id, -1)}
                              className="p-1.5 bg-white rounded shadow-sm hover:bg-gray-50 text-gray-700 transition-colors cursor-pointer"
                              title={item.unit === 'kg' ? "Diminuir 50g" : "Diminuir 1 un"}
                            >
                              <Minus className="w-4 h-4 sm:w-5 h-5" />
                            </button>
                            <span className="min-w-[70px] text-center font-black text-gray-800 text-sm md:text-base">
                              {item.unit === 'kg'
                                ? `${Number(item.quantity).toFixed(3).replace(".", ",")} kg`
                                : item.quantity}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.id, 1)}
                              className="p-1.5 bg-white rounded shadow-sm hover:bg-gray-50 text-gray-700 transition-colors cursor-pointer"
                              title={item.unit === 'kg' ? "Aumentar 50g" : "Aumentar 1 un"}
                            >
                              <Plus className="w-4 h-4 sm:w-5 h-5" />
                            </button>
                          </div>
                          {item.unit === 'kg' && (
                            <button
                              type="button"
                              onClick={() => openWeighModalForCartItem(item)}
                              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-black rounded-lg text-[11px] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                              title="Alterar peso, escolher atalho ou digitar valor em R$"
                            >
                              <Scale className="w-3.5 h-3.5 text-amber-700" />
                              Alterar Peso
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Unit Price */}
                      <div className="col-span-2 w-full md:text-right flex items-center justify-between md:block">
                        <span className="md:hidden text-gray-500 text-xs font-bold uppercase tracking-wider">Preço un.</span>
                        <p className="text-gray-600 font-medium whitespace-nowrap text-right">
                          <span className="hidden md:inline">R$ </span>{parsedPrice(item.price).toFixed(2).replace(".", ",")}
                        </p>
                      </div>

                      {/* Subtotal */}
                      <div className="col-span-2 w-full md:text-right flex items-center justify-between md:block pt-3 border-t border-gray-100 md:border-none md:pt-0">
                         <span className="md:hidden text-gray-500 text-xs font-bold uppercase tracking-wider">Subtotal</span>
                        <p className="font-black text-gray-800 text-lg whitespace-nowrap text-right">
                          R$ {(parsedPrice(item.price) * item.quantity).toFixed(2).replace(".", ",")}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                  </AnimatePresence>
                </div>
              )}
            </div>

            {/* Dados do Cliente e Observações */}
            <div className="mb-6 space-y-4 border-t pt-6 bg-white shrink-0">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-widest">
                  Nome do Cliente
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Opcional"
                  className="w-full border-2 border-gray-200 rounded-xl p-3 focus:border-gray-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-widest">
                  Observações no Pedido
                </label>
                <textarea
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  placeholder="Ex: sem cebola, ponto da carne, etc..."
                  className="w-full border-2 border-gray-200 rounded-xl p-3 h-20 focus:border-gray-500 outline-none resize-none"
                />
              </div>
            </div>

            {/* Forma de Pagamento - Moved inside scroll area */}
            <div className="mb-6">
              <p className="text-xs font-bold text-gray-500 mb-3 uppercase tracking-widest">
                Escolha a Forma de Pagamento
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  onClick={() => setPaymentMethod("dinheiro")}
                  className={`flex flex-col items-center justify-center p-3 sm:p-4 rounded-xl border-2 font-bold transition-all ${
                    paymentMethod === "dinheiro"
                      ? "bg-green-50 border-green-500 text-green-700 shadow-md"
                      : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                  }`}
                >
                  <Banknote className="w-6 h-6 sm:w-8 h-8 mb-1 sm:mb-2" />
                  <span className="text-xs sm:text-base text-center">
                    Dinheiro
                  </span>
                </button>
                <button
                  onClick={() => setPaymentMethod("cartao")}
                  className={`flex flex-col items-center justify-center p-3 sm:p-4 rounded-xl border-2 font-bold transition-all ${
                    paymentMethod === "cartao"
                      ? "bg-red-50 border-red-500 text-red-700 shadow-md"
                      : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                  }`}
                >
                  <CreditCard className="w-6 h-6 sm:w-8 h-8 mb-1 sm:mb-2" />
                  <span className="text-xs sm:text-base text-center">
                    Cartão
                  </span>
                </button>
                <button
                  onClick={() => setPaymentMethod("pix")}
                  className={`flex flex-col items-center justify-center p-3 sm:p-4 rounded-xl border-2 font-bold transition-all ${
                    paymentMethod === "pix"
                      ? "bg-purple-50 border-purple-500 text-purple-700 shadow-md"
                      : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                  }`}
                >
                  <QrCode className="w-6 h-6 sm:w-8 h-8 mb-1 sm:mb-2" />
                  <span className="text-xs sm:text-base text-center">PIX</span>
                </button>
                <button
                  onClick={() => setPaymentMethod("multiplo")}
                  className={`flex flex-col items-center justify-center p-3 sm:p-4 rounded-xl border-2 font-bold transition-all ${
                    paymentMethod === "multiplo"
                      ? "bg-blue-50 border-blue-500 text-blue-700 shadow-md"
                      : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                  }`}
                >
                  <Wallet className="w-6 h-6 sm:w-8 h-8 mb-1 sm:mb-2" />
                  <span className="text-xs sm:text-base text-center">Múltiplo</span>
                </button>
              </div>

              {paymentMethod === "multiplo" && (
                <div className="mt-4 p-4 border border-blue-200 bg-blue-50 rounded-xl space-y-3">
                  <h4 className="font-bold text-blue-800 text-sm">Valores por método:</h4>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">Dinheiro:</span>
                    <input type="number" step="0.01" min="0" value={splitPayments.dinheiro} onChange={e => setSplitPayments({...splitPayments, dinheiro: e.target.value})} className="w-24 border border-blue-200 rounded p-1 text-right outline-none focus:border-blue-500" placeholder="0,00" />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">Cartão:</span>
                    <input type="number" step="0.01" min="0" value={splitPayments.cartao} onChange={e => setSplitPayments({...splitPayments, cartao: e.target.value})} className="w-24 border border-blue-200 rounded p-1 text-right outline-none focus:border-blue-500" placeholder="0,00" />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">PIX:</span>
                    <input type="number" step="0.01" min="0" value={splitPayments.pix} onChange={e => setSplitPayments({...splitPayments, pix: e.target.value})} className="w-24 border border-blue-200 rounded p-1 text-right outline-none focus:border-blue-500" placeholder="0,00" />
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-blue-200">
                    <span className="text-sm font-bold text-blue-800">Soma / Total:</span>
                    <span className={`text-sm font-bold ${Math.abs((Number(splitPayments.dinheiro) || 0) + (Number(splitPayments.cartao) || 0) + (Number(splitPayments.pix) || 0) - total) > 0.01 ? 'text-red-600' : 'text-green-600'}`}>
                      R$ {((Number(splitPayments.dinheiro) || 0) + (Number(splitPayments.cartao) || 0) + (Number(splitPayments.pix) || 0)).toFixed(2).replace('.', ',')} / R$ {total.toFixed(2).replace('.', ',')}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="p-4 sm:p-6 border-t bg-gray-50 flex-none shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] sm:shadow-none pb-safe">
            <div className="mb-4 sm:mb-6 bg-white p-3 sm:p-4 rounded-xl border shadow-sm">
              <div className="flex justify-between items-center mb-2">
                <span className="text-gray-500 font-medium text-sm sm:text-base">
                  Subtotal
                </span>
                <span className="text-lg font-bold text-gray-700">
                  R$ {subtotal.toFixed(2).replace(".", ",")}
                </span>
              </div>
              <div className="flex justify-between items-center mb-2 border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium text-sm sm:text-base">
                  Desconto (R$)
                </span>
                <input
                  type="number"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value ? Number(e.target.value) : "")}
                  className="w-24 border-2 border-gray-200 rounded-lg p-1 text-right focus:border-gray-500 outline-none"
                  placeholder="0,00"
                  min="0"
                  step="0.01"
                />
              </div>
              <div className="flex justify-between items-center pt-2">
                <span className="text-gray-600 font-bold text-md sm:text-lg">
                  Total a Pagar
                </span>
                <span className="text-2xl sm:text-3xl font-black text-gray-800">
                  R$ {total.toFixed(2).replace(".", ",")}
                </span>
              </div>
            </div>
            <button
              onClick={handleCheckout}
              disabled={cart.length === 0 || isProcessing}
              className="w-full bg-green-600 text-white py-3 sm:py-4 rounded-xl font-bold text-lg sm:text-xl shadow-lg hover:bg-green-700 hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center transition-all"
            >
              <CheckCircle className="w-6 h-6 sm:w-7 h-7 mr-2" />
              {isProcessing ? "Finalizando..." : "Finalizar Venda"}
            </button>
          </div>
        </div>
      )}

      {/* Password Modal */}
      {lastPassword && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg p-8 max-w-sm w-full text-center">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle className="w-8 h-8 text-green-600" />
            </div>
            <h2 className="text-2xl font-bold text-gray-800 mb-2">
              Venda Concluída!
            </h2>
            <p className="text-gray-600 mb-6">Senha do pedido:</p>
            <div className="text-6xl font-black text-red-600 mb-8 tracking-widest">
              {lastPassword}
            </div>
            <div className="space-y-3">
              <button
                onClick={() => {
                  if (lastOrder) handlePrint(lastOrder);
                }}
                className="w-full bg-gray-100 text-gray-700 py-3 rounded-lg font-bold hover:bg-gray-200 flex items-center justify-center"
              >
                <Printer className="w-5 h-5 mr-2" />
                Imprimir Novamente
              </button>
              <button
                onClick={() => {
                  setLastPassword(null);
                  setLastOrder(null);
                }}
                className="w-full bg-red-600 text-white py-3 rounded-lg font-bold hover:bg-red-700"
              >
                Novo Pedido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Pesagem / Cobrança por Kilo */}
      <WeightModal
        isOpen={isWeighModalOpen}
        product={weighingProduct}
        initialWeight={weighingCartItem ? parseItemQuantity(weighingCartItem.quantity) : 0.5}
        initialObservation={weighingCartItem?.observation || ""}
        onClose={() => {
          setIsWeighModalOpen(false);
          setWeighingProduct(null);
          setWeighingCartItem(null);
        }}
        onConfirm={handleConfirmWeight}
      />

      {/* Modal de Importação do Churrasco / Colar Proposta */}
      <ImportChurrascoModal
        isOpen={isImportChurrascoOpen}
        onClose={() => setIsImportChurrascoOpen(false)}
        onImport={handleImportChurrascoItems}
      />
    </div>
  );
}
