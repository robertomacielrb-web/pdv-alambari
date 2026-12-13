import React, { useState, useEffect, useRef } from "react";
import { collection, query, onSnapshot, doc, getDoc, addDoc, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { ShoppingBag, ChevronRight, MapPin, Truck, Plus, Minus, Trash2, Smartphone, Banknote, CreditCard, QrCode, Scale, CheckCircle2, MessageCircle } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useStoreSettings } from "../contexts/StoreSettingsContext";
import { DEFAULT_DELIVERY_REGIONS, DeliveryRegion } from "../data/deliveryRegions";

interface Product {
  id: string;
  name: string;
  price: number;
  category: string;
  unit?: 'unidade' | 'kg';
  showInDelivery?: boolean;
}

interface CartItem extends Product {
  quantity: number;
  observation?: string;
}

export default function Cardapio() {
  const { logoUrl, storeName, whatsappNumber: contextWhatsapp, deliveryRegions: contextRegions } = useStoreSettings();
  const availableRegions: DeliveryRegion[] = (contextRegions && contextRegions.length > 0) ? contextRegions : DEFAULT_DELIVERY_REGIONS;
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [whatsappNumber, setWhatsappNumber] = useState<string>("");
  const [step, setStep] = useState<"catalog" | "checkout">("catalog");
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const orderIdRef = useRef<string | null>(null);

  // Checkout Form
  const [orderMode, setOrderMode] = useState<"entrega" | "retirada">("entrega");
  const [customerName, setCustomerName] = useState("");
  const [address, setAddress] = useState("");
  const [selectedRegionId, setSelectedRegionId] = useState<string>("");
  const [selectedRegionName, setSelectedRegionName] = useState<string>("");
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<"dinheiro" | "cartao" | "pix">("dinheiro");
  const [troco, setTroco] = useState("");
  const [observations, setObservations] = useState("");

  useEffect(() => {
    // Load products
    const unsubProducts = onSnapshot(collection(db, "products"), (snapshot) => {
      const prods: Product[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        if (data.erpOnly) return; // Do not show ERP-only products here
        if (data.showInDelivery === false) return; // Do not show products hidden from delivery menu
        prods.push({
          id: doc.id,
          ...data,
          category: data.category ? data.category.trim() : "",
          unit: data.unit || "unidade",
          showInDelivery: data.showInDelivery,
        } as Product);
      });
      setProducts(prods);
    });

    // Load whatsapp settings
    const loadSettings = async () => {
      try {
        const docRef = doc(db, "settings", "store");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists() && docSnap.data().whatsappNumber) {
          setWhatsappNumber(docSnap.data().whatsappNumber);
        }
      } catch (error) {
        console.error("Error loading settings:", error);
      }
    };
    loadSettings();

    return () => unsubProducts();
  }, []);

  const groupedProducts = React.useMemo(() => {
    const filtered = products.filter((p) => {
      const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = selectedCategory === "all" || p.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });

    return filtered.reduce((acc, product) => {
      if (!acc[product.category]) {
        acc[product.category] = [];
      }
      acc[product.category].push(product);
      return acc;
    }, {} as Record<string, Product[]>);
  }, [products, searchTerm, selectedCategory]);

  const categories = React.useMemo(() => ["all", ...Array.from(new Set(products.map((p) => p.category)))], [products]);

  const [addedItemName, setAddedItemName] = useState<string | null>(null);

  const addToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.id === product.id ? { ...item, quantity: Number(item.quantity) + 1 } : item
        );
      }
      return [...prev, { ...product, quantity: 1, observation: "" }];
    });
    
    setAddedItemName(product.name);
    setTimeout(() => {
      setAddedItemName(null);
    }, 1500);
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const newQ = Number(item.quantity) + delta;
          return newQ > 0 ? { ...item, quantity: newQ } : item;
        }
        return item;
      })
    );
  };

  const updateObservation = (id: string, obs: string) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          return { ...item, observation: obs };
        }
        return item;
      })
    );
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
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

  const subtotal = cart.reduce((sum, item) => sum + parsedPrice(item.price) * item.quantity, 0);
  const finalTotal = subtotal + (orderMode === "retirada" ? 0 : (deliveryFee || 0));

  const handleSendOrder = async () => {
    if (isSubmittingRef.current || isSubmitting) {
      return;
    }

    if (cart.length === 0) {
      alert("Seu carrinho está vazio!");
      return;
    }

    if (!customerName.trim()) {
      alert("Por favor, preencha seu nome para identificação do pedido.");
      return;
    }

    if (orderMode === "entrega" && !address.trim()) {
      alert("Por favor, preencha seu endereço para a entrega.");
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const effectivePhone = (whatsappNumber || contextWhatsapp || "").trim();
    const cleanedDigits = effectivePhone.replace(/\D/g, "");
    let phoneWithCountry = "";
    if (cleanedDigits) {
      phoneWithCountry =
        cleanedDigits.length <= 11 && cleanedDigits.length >= 10
          ? `55${cleanedDigits}`
          : cleanedDigits;
    }

    const isRetirada = orderMode === "retirada";
    const finalAddress = isRetirada ? (address.trim() || "Retirada no Balcão (Buscar na Loja)") : address.trim();
    const finalRegion = isRetirada ? "Retirada no Balcão" : (selectedRegionName || "");
    const finalFee = isRetirada ? 0 : (Number(deliveryFee) || 0);

    // Use an idempotent document ID for this checkout session to guarantee no duplicate orders in Firestore
    if (!orderIdRef.current) {
      orderIdRef.current = `deliv_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
    }
    const currentOrderId = orderIdRef.current;

    // Register or update order in Firestore using idempotent document ID
    try {
      const orderPayload = {
        type: "delivery",
        deliveryType: orderMode,
        isRetirada: isRetirada,
        status: "open",
        items: cart.map((item) => ({
          productId: item.id || "unknown",
          name: item.name || "Produto",
          price: parsedPrice(item.price),
          quantity: Number(item.quantity) || 1,
          unit: item.unit || "unidade",
          observation: item.observation || "",
          productionStatus: "pending",
        })),
        total: Number(finalTotal) || 0,
        subtotal: Number(subtotal) || 0,
        deliveryFee: finalFee,
        deliveryRegion: finalRegion,
        customerName: customerName.trim(),
        deliveryAddress: finalAddress,
        paymentMethod,
        observations: observations.trim(),
        createdAt: new Date().toISOString(),
      };
      await setDoc(doc(db, "orders", currentOrderId), orderPayload);
    } catch (err) {
      console.warn("Não foi possível registrar o pedido no banco em tempo real:", err);
    }

    const itemsText = cart
      .map((item) => {
        const isKg = item.unit === "kg";
        const qtyLabel = isKg ? `${item.quantity} kg` : `${item.quantity}x`;
        const itemTotal = (parsedPrice(item.price) * item.quantity).toFixed(2).replace(".", ",");
        let line = `• *${qtyLabel}* ${item.name} - R$ ${itemTotal}`;
        if (isKg) {
          line += ` _(R$ ${parsedPrice(item.price).toFixed(2).replace(".", ",")}/kg)_`;
        }
        if (item.observation) {
          line += `\n   _Obs: ${item.observation}_`;
        }
        return line;
      })
      .join("\n");

    const paymentLabels = {
      dinheiro: "Dinheiro",
      cartao: "Cartão",
      pix: "PIX",
    };

    let message = "";
    if (isRetirada) {
      message = `*NOVO PEDIDO (RETIRADA NO BALCÃO)* 🛍️\n\n`;
      message += `*Cliente:* ${customerName.trim()}\n`;
      message += `*Modalidade:* Retirada na Loja (Cliente retira no balcão)\n`;
      if (address.trim()) {
        message += `*Obs. Identificação/Retirada:* ${address.trim()}\n`;
      }
      message += `\n*ITENS DO PEDIDO:*\n${itemsText}\n\n`;
      message += `*Subtotal:* R$ ${subtotal.toFixed(2).replace(".", ",")}\n`;
      message += `*Taxa de Entrega:* Grátis (Retirada)\n`;
      message += `*TOTAL DO PEDIDO: R$ ${finalTotal.toFixed(2).replace(".", ",")}*\n\n`;
      message += `*Forma de Pagamento:* ${paymentLabels[paymentMethod]}\n`;
      if (paymentMethod === "dinheiro" && troco) {
        message += `*Troco para:* R$ ${troco}\n`;
      }
      if (observations.trim()) {
        message += `*Observações Gerais:*\n${observations.trim()}\n`;
      }
      message += `\n_Avisem-me assim que estiver pronto para eu retirar no balcão!_`;
    } else {
      message = `*NOVO PEDIDO (DELIVERY)* 🛵\n\n`;
      message += `*Cliente:* ${customerName.trim()}\n`;
      message += `*Endereço:* ${address.trim()}\n`;
      if (selectedRegionName) {
        message += `*Região de Entrega:* ${selectedRegionName}\n`;
      }
      message += `\n*ITENS DO PEDIDO:*\n${itemsText}\n\n`;
      message += `*Subtotal:* R$ ${subtotal.toFixed(2).replace(".", ",")}\n`;
      if (deliveryFee > 0) {
        message += `*Taxa de Entrega:* R$ ${deliveryFee.toFixed(2).replace(".", ",")}\n`;
      } else if (selectedRegionName) {
        message += `*Taxa de Entrega:* Grátis\n`;
      } else {
        message += `*Taxa de Entrega:* A confirmar\n`;
      }
      message += `*TOTAL DO PEDIDO: R$ ${finalTotal.toFixed(2).replace(".", ",")}*\n\n`;
      message += `*Forma de Pagamento:* ${paymentLabels[paymentMethod]}\n`;
      if (paymentMethod === "dinheiro" && troco) {
        message += `*Troco para:* R$ ${troco}\n`;
      }
      if (observations.trim()) {
        message += `*Observações Gerais:*\n${observations.trim()}\n`;
      }
    }

    const encodedMessage = encodeURIComponent(message);
    const whatsappUrl = phoneWithCountry
      ? `https://api.whatsapp.com/send?phone=${phoneWithCountry}&text=${encodedMessage}`
      : `https://api.whatsapp.com/send?text=${encodedMessage}`;

    setLastWhatsappUrl(whatsappUrl);
    setOrderPlaced(true);

    // Try opening WhatsApp in a new tab; if blocked by browser/iframe, the confirmation modal already provides a direct link button
    try {
      window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      console.warn("Popup blocked; confirmation modal fallback ready:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      {/* Header Public */}
      <header className="bg-gray-900 border-b border-gray-800 text-white p-3 sm:p-4 shadow-md sticky top-0 z-20">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={logoUrl || "/logo.png"}
              alt={storeName || "Alambari Defumados"}
              className="h-10 w-10 sm:h-12 sm:w-12 rounded-full object-cover border-2 border-red-600 shadow-sm shrink-0"
              referrerPolicy="no-referrer"
            />
            <div>
              <h1 className="text-lg sm:text-xl font-black tracking-tight leading-none text-white">{storeName || "ALAMBARI DEFUMADOS"}</h1>
              <p className="text-[11px] sm:text-xs text-red-500 font-semibold tracking-wider">Cardápio Digital & Pedidos</p>
            </div>
          </div>
          {step === "checkout" && (
            <button
              onClick={() => setStep("catalog")}
              className="text-white font-bold bg-white/20 px-3 py-1.5 rounded-lg text-sm hover:bg-white/30"
            >
              Voltar ao Cardápio
            </button>
          )}
        </div>
      </header>

      {step === "catalog" && (
        <main className="flex-1 w-full max-w-4xl mx-auto p-4 pb-32">
          {/* Categorias e Busca */}
          <div className="mb-6 space-y-4">
            <input
              type="text"
              placeholder="🔍 Buscar no cardápio..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-xl p-3 focus:ring-2 focus:ring-orange-500 outline-none shadow-sm"
            />

            <div className="flex overflow-x-auto gap-2 pb-2 scrollbar-none">
              {categories.map((cat, idx) => (
                <button
                  key={idx}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-5 py-2.5 rounded-full font-bold text-sm whitespace-nowrap transition-all ${
                    selectedCategory === cat
                      ? "bg-orange-600 text-white shadow-md"
                      : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"
                  }`}
                >
                  {cat === "all" ? "🔥 Todos" : cat}
                </button>
              ))}
            </div>
          </div>

          {/* Produtos */}
          <div>
            {Object.keys(groupedProducts).length === 0 ? (
              <div className="text-center py-12 text-gray-500">Nenhum produto encontrado.</div>
            ) : (
              Object.keys(groupedProducts).sort().map((category) => (
                <div key={category} className="mb-8">
                  <h2 className="text-lg font-black text-gray-800 mb-4 capitalize">
                    {category}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {groupedProducts[category]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((product) => (
                        <div
                          key={product.id}
                          className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col hover:border-orange-200 transition-colors"
                        >
                          <div className="flex-1">
                            <div className="flex items-center gap-1.5 mb-1.5">
                              {product.unit === 'kg' ? (
                                <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 font-black px-2 py-0.5 rounded-full flex items-center gap-1">
                                  <Scale className="w-3 h-3 text-amber-700" />
                                  Cobrança por Kg
                                </span>
                              ) : (
                                <span className="text-[10px] bg-gray-100 text-gray-600 font-semibold px-2 py-0.5 rounded-full">
                                  Unidade
                                </span>
                              )}
                            </div>
                            <h3 className="font-bold text-gray-900 leading-tight mb-1">
                              {product.name}
                            </h3>
                            <p className="text-orange-600 font-extrabold text-lg mt-2 flex items-baseline gap-1">
                              <span>R$ {parsedPrice(product.price).toFixed(2).replace(".", ",")}</span>
                              <span className="text-xs font-bold text-gray-500">
                                {product.unit === 'kg' ? '/ kg' : '/ un'}
                              </span>
                            </p>
                          </div>
                          <button
                            onClick={() => addToCart(product)}
                            className="mt-4 w-full bg-orange-50 text-orange-700 py-2.5 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-orange-100 transition-colors cursor-pointer"
                          >
                            <Plus className="w-5 h-5" /> Adicionar
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </main>
      )}

      {step === "checkout" && (
        <main className="flex-1 w-full max-w-xl mx-auto p-4 pb-32">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 mb-6">
            <h2 className="text-xl font-black text-gray-800 mb-6 flex items-center gap-2">
              <ShoppingBag className="w-6 h-6 text-orange-600" />
              Seu Pedido
            </h2>

            {cart.length === 0 ? (
              <p className="text-gray-500 text-center py-4">Seu carrinho está vazio.</p>
            ) : (
              <div className="space-y-4">
                <AnimatePresence>
                  {cart.map((item) => (
                    <motion.div
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      key={item.id}
                      className="border-b border-gray-100 pb-4 last:border-0 last:pb-0"
                    >
                      <div className="flex justify-between items-start gap-4 mb-2">
                        <div className="flex-1">
                          <h4 className="font-bold text-gray-800 leading-tight">{item.name}</h4>
                          <p className="text-orange-600 font-bold text-sm">
                            R$ {(parsedPrice(item.price) * item.quantity).toFixed(2).replace(".", ",")}
                          </p>
                        </div>
                        <button
                          onClick={() => removeFromCart(item.id)}
                          className="text-red-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>

                      <input
                        type="text"
                        placeholder="Observação (Ex: sem cebola)"
                        value={item.observation || ""}
                        onChange={(e) => updateObservation(item.id, e.target.value)}
                        className="w-full text-sm bg-gray-50 border border-gray-200 rounded-lg p-2 mb-3 outline-none focus:ring-1 focus:ring-orange-500"
                      />

                      <div className="flex items-center gap-4">
                        <div className="flex items-center bg-gray-100 rounded-lg p-1">
                          <button
                            onClick={() => updateQuantity(item.id, -1)}
                            className="w-8 h-8 flex items-center justify-center bg-white rounded shadow-sm text-gray-700"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="min-w-[2rem] px-1 flex justify-center font-bold">
                            {item.unit === 'kg' ? `${item.quantity}kg` : item.quantity}
                          </span>
                          <button
                            onClick={() => updateQuantity(item.id, 1)}
                            className="w-8 h-8 flex items-center justify-center bg-white rounded shadow-sm text-gray-700"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 mb-6 space-y-5">
            {/* Modalidade: Entrega vs Retirada */}
            <div className="border-b pb-5">
              <label className="block text-xs font-black text-gray-500 uppercase tracking-wider mb-2.5">
                Como você deseja receber seu pedido?
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOrderMode("entrega")}
                  className={`flex items-center justify-center gap-2 p-3 sm:p-3.5 rounded-xl font-black text-xs sm:text-sm transition-all cursor-pointer border-2 ${
                    orderMode === "entrega"
                      ? "border-orange-600 bg-orange-50 text-orange-800 shadow-sm ring-2 ring-orange-200"
                      : "border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <Truck className="w-4 h-4 text-orange-600 shrink-0" />
                  <span>🛵 Entrega em Casa</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOrderMode("retirada");
                    setSelectedRegionId("");
                    setSelectedRegionName("");
                    setDeliveryFee(0);
                  }}
                  className={`flex items-center justify-center gap-2 p-3 sm:p-3.5 rounded-xl font-black text-xs sm:text-sm transition-all cursor-pointer border-2 ${
                    orderMode === "retirada"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-900 shadow-sm ring-2 ring-emerald-200"
                      : "border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <ShoppingBag className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>🛍️ Retirar no Balcão</span>
                </button>
              </div>
            </div>

            {orderMode === "retirada" ? (
              /* CARD DE RETIRADA NO BALCÃO */
              <div className="space-y-4">
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 font-bold text-xl shadow-xs">
                    🛍️
                  </div>
                  <div>
                    <h3 className="font-black text-emerald-950 text-sm sm:text-base">
                      Retirada no Balcão (Buscar na Loja)
                    </h3>
                    <p className="text-xs text-emerald-800 mt-1 leading-relaxed">
                      Você <strong>não paga taxa de entrega</strong>! Quando seu pedido estiver pronto, avisaremos você pelo WhatsApp para retirar no balcão da loja.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">
                    Seu Nome Completo <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ex: Carlos Silva"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 outline-none focus:border-emerald-500 focus:bg-white transition-colors font-medium"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">
                    Observação de Retirada (Opcional)
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Ex: Vou buscar em 20 minutos / Meu irmão vai retirar..."
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 outline-none focus:border-emerald-500 focus:bg-white transition-colors"
                  />
                </div>
              </div>
            ) : (
              /* CAMPOS DE ENTREGA EM DOMICÍLIO */
              <>
                <h2 className="text-xl font-black text-gray-800 flex items-center gap-2 border-b pb-4">
                  <MapPin className="w-6 h-6 text-orange-600" />
                  Onde Entregar?
                </h2>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">
                    Seu Nome <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ex: João da Silva"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 outline-none focus:border-orange-500 focus:bg-white transition-colors"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">
                    Endereço Completo <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Rua, Número, Bairro, Ponto de Referência..."
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 h-24 resize-none outline-none focus:border-orange-500 focus:bg-white transition-colors"
                    required
                  />
                </div>

                {/* Região / Bairro de Entrega */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-sm font-bold text-gray-700 flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-orange-600" />
                      Região / Bairro de Entrega
                    </label>
                    {selectedRegionName && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRegionId("");
                          setSelectedRegionName("");
                          setDeliveryFee(0);
                        }}
                        className="text-xs text-gray-500 hover:text-red-600 underline font-medium cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>

                  <select
                    value={selectedRegionId}
                    onChange={(e) => {
                      const regId = e.target.value;
                      setSelectedRegionId(regId);
                      if (!regId) {
                        setSelectedRegionName("");
                        setDeliveryFee(0);
                        return;
                      }
                      if (regId === "other") {
                        setSelectedRegionName("Outra Região");
                        setDeliveryFee(0);
                        return;
                      }
                      const found = availableRegions.find((r) => r.id === regId);
                      if (found) {
                        setSelectedRegionName(found.name);
                        setDeliveryFee(found.fee);
                      }
                    }}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 outline-none focus:border-orange-500 focus:bg-white transition-colors font-semibold text-gray-800 text-sm"
                  >
                    <option value="">Selecione seu bairro ou região...</option>
                    {availableRegions.map((region) => (
                      <option key={region.id} value={region.id}>
                        {region.name} — Taxa: R$ {region.fee.toFixed(2).replace('.', ',')}
                      </option>
                    ))}
                    <option value="other">Outra localidade (consultar taxa)</option>
                  </select>

                  {/* Botões rápidos das regiões */}
                  <div className="mt-2.5">
                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                      Selecione rapidamente seu bairro:
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-1.5 bg-gray-100/70 rounded-xl border border-gray-200">
                      {availableRegions.map((region) => {
                        const isSelected = selectedRegionId === region.id;
                        return (
                          <button
                            key={region.id}
                            type="button"
                            onClick={() => {
                              setSelectedRegionId(region.id);
                              setSelectedRegionName(region.name);
                              setDeliveryFee(region.fee);
                            }}
                            className={`text-xs p-2 rounded-lg font-bold flex items-center justify-between gap-1 transition-all cursor-pointer border ${
                              isSelected
                                ? "bg-orange-600 text-white shadow-sm ring-2 ring-orange-300 border-orange-600"
                                : "bg-white text-gray-700 hover:bg-orange-50 hover:text-orange-800 border-gray-200"
                            }`}
                          >
                            <span className="truncate" title={region.name}>{region.name}</span>
                            <span
                              className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-black ${
                                isSelected ? "bg-orange-800 text-white" : "bg-orange-100 text-orange-900"
                              }`}
                            >
                              R$ {region.fee}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {selectedRegionName && (
                    <div className="mt-2 text-xs bg-orange-50 text-orange-900 border border-orange-200 rounded-lg p-2.5 flex items-center justify-between">
                      <span>
                        Taxa para <strong>{selectedRegionName}</strong>: <strong>{deliveryFee > 0 ? `R$ ${deliveryFee.toFixed(2).replace('.', ',')}` : 'A consultar'}</strong>
                      </span>
                      {!address.includes(selectedRegionName) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddress((prev) => (prev ? `${prev} - ${selectedRegionName}` : selectedRegionName));
                          }}
                          className="text-orange-700 underline font-bold hover:text-orange-900 cursor-pointer ml-2"
                        >
                          + Incluir no endereço
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 mb-6 space-y-5">
            <h2 className="text-xl font-black text-gray-800 flex items-center gap-2 border-b pb-4">
              <Smartphone className="w-6 h-6 text-orange-600" />
              {orderMode === "retirada" ? "Pagamento na Retirada" : "Pagamento na Entrega"}
            </h2>

            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => setPaymentMethod("dinheiro")}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 font-bold transition-all ${
                  paymentMethod === "dinheiro"
                    ? "bg-green-50 border-green-500 text-green-700 shadow-md"
                    : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                }`}
              >
                <Banknote className="w-5 h-5 mb-1" />
                <span className="text-xs text-center">Dinheiro</span>
              </button>
              <button
                onClick={() => setPaymentMethod("cartao")}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 font-bold transition-all ${
                  paymentMethod === "cartao"
                    ? "bg-red-50 border-red-500 text-red-700 shadow-md"
                    : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                }`}
              >
                <CreditCard className="w-5 h-5 mb-1" />
                <span className="text-xs text-center">Cartão</span>
              </button>
              <button
                onClick={() => setPaymentMethod("pix")}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 font-bold transition-all ${
                  paymentMethod === "pix"
                    ? "bg-purple-50 border-purple-500 text-purple-700 shadow-md"
                    : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                }`}
              >
                <QrCode className="w-5 h-5 mb-1" />
                <span className="text-xs text-center">PIX</span>
              </button>
            </div>

            {paymentMethod === "dinheiro" && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
                <label className="block text-sm font-bold text-gray-700 mb-1 mt-4">
                  Precisa de troco para quanto? (Opcional)
                </label>
                <input
                  type="number"
                  value={troco}
                  onChange={(e) => setTroco(e.target.value)}
                  placeholder="Ex: 50"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 outline-none focus:border-orange-500 focus:bg-white"
                />
              </motion.div>
            )}

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1 mt-4">
                Observações do Pedido (Opcional)
              </label>
              <textarea
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Ex: Tocar o interfone..."
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 h-20 resize-none outline-none focus:border-orange-500 focus:bg-white transition-colors"
              />
            </div>
          </div>
        </main>
      )}

      <AnimatePresence>
        {addedItemName && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-28 left-1/2 transform -translate-x-1/2 bg-green-600 text-white px-6 py-3 rounded-full font-bold shadow-lg z-50 whitespace-nowrap"
          >
            {addedItemName} adicionado!
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Action Bar */}
      {cart.length > 0 && (
        <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-4 shadow-[0_-4px_10px_rgba(0,0,0,0.05)] z-20">
          <div className="max-w-4xl mx-auto">
            {step === "catalog" ? (
              <button
                onClick={() => setStep("checkout")}
                className="w-full bg-orange-600 text-white font-black text-lg py-4 rounded-2xl shadow-lg hover:bg-orange-700 transition-colors flex items-center justify-between px-6"
              >
                <div className="flex items-center gap-3">
                  <span className="bg-white text-orange-600 w-8 h-8 rounded-full flex items-center justify-center text-sm">
                    {cart.reduce((sum, item) => sum + item.quantity, 0)}
                  </span>
                  Ver Pedido
                </div>
                <span>R$ {subtotal.toFixed(2).replace(".", ",")}</span>
              </button>
            ) : (
              <div className="max-w-xl mx-auto space-y-2.5">
                <div className="space-y-1 px-1">
                  <div className="flex justify-between items-center text-xs sm:text-sm text-gray-500 font-semibold">
                    <span>Subtotal dos itens:</span>
                    <span>R$ {subtotal.toFixed(2).replace(".", ",")}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs sm:text-sm font-semibold text-gray-700">
                    <span className="flex items-center gap-1">
                      {orderMode === "retirada" ? (
                        <>
                          <ShoppingBag className="w-3.5 h-3.5 text-emerald-600" />
                          Retirada no Balcão:
                        </>
                      ) : (
                        <>
                          <Truck className="w-3.5 h-3.5 text-orange-600" />
                          Taxa de Entrega:
                        </>
                      )}
                    </span>
                    <span className={orderMode === "retirada" ? "font-bold text-emerald-600" : (deliveryFee > 0 ? "font-bold text-gray-800" : "text-amber-700")}>
                      {orderMode === "retirada"
                        ? "Grátis (Sem taxa)"
                        : deliveryFee > 0
                        ? `R$ ${deliveryFee.toFixed(2).replace(".", ",")}`
                        : selectedRegionName
                        ? "Grátis / A combinar"
                        : "Selecione a região"}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1.5 border-t border-gray-100">
                    <span className="font-extrabold text-gray-800 text-base">Total do Pedido:</span>
                    <span className="font-black text-2xl text-orange-600">
                      R$ {finalTotal.toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                </div>
                <button
                  onClick={handleSendOrder}
                  disabled={isSubmitting || cart.length === 0}
                  className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-lg py-4 rounded-2xl shadow-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span>Enviando Pedido...</span>
                    </>
                  ) : (
                    <>
                      <MessageCircle className="w-6 h-6" />
                      <span>Enviar Pedido p/ WhatsApp</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Confirmação & Fallback Direto do WhatsApp */}
      {orderPlaced && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 text-center shadow-2xl space-y-4">
            <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div>
              <h3 className="text-xl font-black text-gray-900">
                Pedido Registrado! 🛵🎉
              </h3>
              <p className="text-gray-600 text-sm mt-1.5 leading-relaxed">
                Seu pedido foi registrado em nossa cozinha. Caso a janela do WhatsApp não tenha aberto automaticamente no seu aparelho, clique no botão abaixo para concluir o envio da mensagem:
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <a
                href={lastWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full bg-green-600 hover:bg-green-700 text-white font-black py-3.5 px-4 rounded-2xl shadow-md transition-colors flex items-center justify-center gap-2 text-base"
              >
                <MessageCircle className="w-5 h-5" />
                Abrir Mensagem no WhatsApp
              </a>

              <button
                type="button"
                onClick={() => {
                  orderIdRef.current = null;
                  isSubmittingRef.current = false;
                  setIsSubmitting(false);
                  setOrderPlaced(false);
                  setCart([]);
                  setStep("catalog");
                }}
                className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-3 px-4 rounded-2xl transition-colors text-sm cursor-pointer"
              >
                Fazer Novo Pedido / Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
