import React, { useState, useEffect } from 'react';
import { 
  Bluetooth, 
  Printer, 
  Settings, 
  PrinterIcon, 
  Info, 
  Store, 
  Save, 
  ExternalLink, 
  Copy, 
  Shield, 
  Download,
  Bell,
  Volume2,
  VolumeX,
  Truck,
  Coffee,
  CheckCircle2,
  AlertTriangle,
  Play,
  HelpCircle,
  Lock,
  Unlock,
  Key,
  Eye,
  EyeOff,
  User,
  Upload,
  Image as ImageIcon,
  RotateCcw,
  Link as LinkIcon,
  Sparkles,
  Check,
  X,
  Maximize2,
  Minimize2,
  Monitor,
  Receipt,
  Plus,
  Trash2,
  MapPin,
  Search
} from 'lucide-react';
import { thermalPrinter, formatCustomerSenhaHighlight } from '../lib/printer';
import { doc, getDoc, setDoc, collection, getDocs } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useNotifications } from '../contexts/NotificationContext';
import { useCashierAuth } from '../contexts/CashierAuthContext';
import { useStoreSettings } from '../contexts/StoreSettingsContext';
import { useFullscreen } from '../contexts/FullscreenContext';
import { useBluetoothPrinter } from '../contexts/BluetoothPrinterContext';
import { compressAndResizeImage } from '../lib/imageCompressor';
import { DEFAULT_DELIVERY_REGIONS, DeliveryRegion } from '../data/deliveryRegions';

export default function Configuracoes() {
  const {
    isFullscreen,
    toggleFullscreen,
    autoFullscreenEnabled,
    setAutoFullscreenEnabled,
    error: fullscreenError,
    clearError: clearFullscreenError,
  } = useFullscreen();

  const {
    isSupported: isBtSupported,
    isConnected,
    isConnecting: isLoading,
    deviceName,
    printMode,
    setPrintMode,
    paperWidth,
    setPaperWidth,
    printCopiesCustomer,
    setPrintCopiesCustomer,
    printCopiesProduction,
    setPrintCopiesProduction,
    connect: handleConnectBtContext,
    disconnect: handleDisconnectBt,
    testPrint: runTestPrint,
  } = useBluetoothPrinter();
  
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);

  const {
    logoUrl,
    isCustomLogo,
    storeName,
    deliveryRegions: contextDeliveryRegions,
    tablePrintKitchenOnly,
    updateLogo,
    resetLogo,
    updateSettings,
  } = useStoreSettings();

  const [isSavingTablePrintOpt, setIsSavingTablePrintOpt] = useState(false);
  const [tablePrintOptSaved, setTablePrintOptSaved] = useState(false);

  const [currentStoreName, setCurrentStoreName] = useState(storeName || 'Alambari Defumados');
  const [deliveryRegionsList, setDeliveryRegionsList] = useState<DeliveryRegion[]>(
    contextDeliveryRegions && contextDeliveryRegions.length > 0 ? contextDeliveryRegions : DEFAULT_DELIVERY_REGIONS
  );
  const [newRegionName, setNewRegionName] = useState('');
  const [newRegionFee, setNewRegionFee] = useState('');
  const [searchRegionTerm, setSearchRegionTerm] = useState('');
  const [isSavingRegions, setIsSavingRegions] = useState(false);
  const [regionSavedMsg, setRegionSavedMsg] = useState(false);

  useEffect(() => {
    if (contextDeliveryRegions && contextDeliveryRegions.length > 0) {
      setDeliveryRegionsList(contextDeliveryRegions);
    }
  }, [contextDeliveryRegions]);

  const handleAddNewRegion = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newRegionName.trim();
    if (!trimmed) {
      alert('Por favor, informe o nome do local ou bairro.');
      return;
    }
    const cleanFee = String(newRegionFee).trim().replace(/[^\d.,]/g, '').replace(',', '.');
    const feeNum = parseFloat(cleanFee) || 0;
    if (feeNum < 0) {
      alert('A taxa de entrega não pode ser negativa.');
      return;
    }

    const newId = `reg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    setDeliveryRegionsList((prev) => [
      ...prev,
      { id: newId, name: trimmed, fee: feeNum },
    ]);
    setNewRegionName('');
    setNewRegionFee('');
  };

  const handleUpdateRegionName = (id: string, newName: string) => {
    setDeliveryRegionsList((prev) =>
      prev.map((r) => (r.id === id ? { ...r, name: newName } : r))
    );
  };

  const handleUpdateRegionFee = (id: string, newFee: number) => {
    setDeliveryRegionsList((prev) =>
      prev.map((r) => (r.id === id ? { ...r, fee: isNaN(newFee) ? 0 : newFee } : r))
    );
  };

  const handleRemoveRegion = (id: string, name: string) => {
    if (window.confirm(`Deseja realmente remover o local "${name}" da lista de entregas?`)) {
      setDeliveryRegionsList((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleResetDefaultRegions = () => {
    if (window.confirm('Deseja restaurar as taxas padrão originais de todas as 12 regiões?')) {
      setDeliveryRegionsList(DEFAULT_DELIVERY_REGIONS);
    }
  };

  const handleSaveDeliveryRegions = async () => {
    // Validate that no region has an empty name
    const hasEmpty = deliveryRegionsList.some((r) => !r.name.trim());
    if (hasEmpty) {
      alert('Existem locais com o nome em branco. Por favor preencha ou exclua os itens sem nome antes de salvar.');
      return;
    }

    setIsSavingRegions(true);
    try {
      const sanitized = deliveryRegionsList.map((r) => ({
        id: r.id,
        name: r.name.trim(),
        fee: Number(r.fee) || 0,
      }));
      const res = await updateSettings({ deliveryRegions: sanitized });
      if (res.success) {
        setRegionSavedMsg(true);
        setTimeout(() => setRegionSavedMsg(false), 3500);
      } else {
        alert('Erro ao salvar taxas: ' + (res.error || 'Tente novamente'));
      }
    } catch (e: any) {
      alert('Erro ao salvar taxas de entrega: ' + (e.message || 'Tente novamente'));
    } finally {
      setIsSavingRegions(false);
    }
  };

  const [logoMethod, setLogoMethod] = useState<'upload' | 'url'>('upload');
  const [pendingLogoPreview, setPendingLogoPreview] = useState<string | null>(null);
  const [logoUrlInput, setLogoUrlInput] = useState('');
  const [isSavingLogo, setIsSavingLogo] = useState(false);
  const [logoFeedback, setLogoFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (storeName) {
      setCurrentStoreName(storeName);
    }
  }, [storeName]);

  const {
    config: cashierConfig,
    updateConfig: updateCashierConfig,
    logout: lockCashier,
    isAuthenticated: isCashierAuthed,
  } = useCashierAuth();
  const [cashierUser, setCashierUser] = useState(cashierConfig.username);
  const [cashierPass, setCashierPass] = useState(cashierConfig.password);
  const [cashierRequireAuth, setCashierRequireAuth] = useState(cashierConfig.requireAuth);
  const [showCashierPass, setShowCashierPass] = useState(false);
  const [isSavingCashierAuth, setIsSavingCashierAuth] = useState(false);

  useEffect(() => {
    setCashierUser(cashierConfig.username);
    setCashierPass(cashierConfig.password);
    setCashierRequireAuth(cashierConfig.requireAuth);
  }, [cashierConfig]);

  const {
    permission,
    isSupported,
    settings: notifSettings,
    updateSettings: updateNotifSettings,
    requestPermission,
    testNotification,
  } = useNotifications();

  useEffect(() => {
    const savedMode = localStorage.getItem('printMode') as 'browser' | 'bluetooth';
    if (savedMode) {
      setPrintMode(savedMode);
    }

    const savedCustomer = localStorage.getItem('printCopiesCustomer');
    if (savedCustomer !== null) {
      setPrintCopiesCustomer(savedCustomer !== 'false');
    }
    const savedProduction = localStorage.getItem('printCopiesProduction');
    if (savedProduction !== null) {
      setPrintCopiesProduction(savedProduction !== 'false');
    }
    
    // Load store settings
    const loadSettings = async () => {
      try {
        const docRef = doc(db, 'settings', 'store');
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setWhatsappNumber(data.whatsappNumber || '');
          setPixKey(data.pixKey || '');
          if (data.storeName) {
            setCurrentStoreName(data.storeName);
          }
        }
      } catch (error) {
        console.error("Error loading settings:", error);
      }
    };
    loadSettings();
  }, []);

  const handleSaveSettings = async () => {
    setIsSavingConfig(true);
    try {
      await setDoc(doc(db, 'settings', 'store'), {
        storeName: currentStoreName.trim() || 'Alambari Defumados',
        whatsappNumber,
        pixKey,
        updatedAt: new Date().toISOString()
      }, { merge: true });
      alert('Configurações da loja salvas com sucesso!');
    } catch (error) {
      alert('Erro ao salvar as configurações.');
      handleFirestoreError(error, OperationType.WRITE, 'settings');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleFileSelect = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setLogoFeedback({ type: 'error', message: 'Por favor, selecione um arquivo de imagem válido (.png, .jpg, .webp, .svg).' });
      return;
    }
    try {
      setIsSavingLogo(true);
      setLogoFeedback(null);
      const compressed = await compressAndResizeImage(file, 400, 400, 0.88);
      setPendingLogoPreview(compressed);
    } catch (err: any) {
      setLogoFeedback({ type: 'error', message: err.message || 'Erro ao processar a imagem selecionada.' });
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handleConfirmSaveLogo = async () => {
    if (!pendingLogoPreview) return;
    setIsSavingLogo(true);
    setLogoFeedback(null);
    const res = await updateLogo(pendingLogoPreview);
    setIsSavingLogo(false);
    if (res.success) {
      setPendingLogoPreview(null);
      setLogoFeedback({ type: 'success', message: 'Nova logo salva e aplicada com sucesso!' });
      setTimeout(() => setLogoFeedback(null), 5000);
    } else {
      setLogoFeedback({ type: 'error', message: res.error || 'Erro ao salvar o logotipo.' });
    }
  };

  const handleApplyLogoUrl = async () => {
    const trimmed = logoUrlInput.trim();
    if (!trimmed) {
      setLogoFeedback({ type: 'error', message: 'Por favor, insira o link da imagem.' });
      return;
    }
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image/')) {
      setLogoFeedback({ type: 'error', message: 'A URL deve iniciar com http:// ou https://' });
      return;
    }
    setIsSavingLogo(true);
    setLogoFeedback(null);
    const res = await updateLogo(trimmed);
    setIsSavingLogo(false);
    if (res.success) {
      setLogoUrlInput('');
      setPendingLogoPreview(null);
      setLogoFeedback({ type: 'success', message: 'Logotipo atualizado com sucesso a partir da URL!' });
      setTimeout(() => setLogoFeedback(null), 5000);
    } else {
      setLogoFeedback({ type: 'error', message: res.error || 'Erro ao salvar o logotipo.' });
    }
  };

  const handleResetLogo = async () => {
    if (!confirm('Deseja realmente restaurar o logotipo original padrão do sistema?')) {
      return;
    }
    setIsSavingLogo(true);
    setLogoFeedback(null);
    const res = await resetLogo();
    setIsSavingLogo(false);
    if (res.success) {
      setPendingLogoPreview(null);
      setLogoFeedback({ type: 'success', message: 'Logotipo padrão restaurado com sucesso!' });
      setTimeout(() => setLogoFeedback(null), 5000);
    } else {
      setLogoFeedback({ type: 'error', message: res.error || 'Erro ao restaurar a logo.' });
    }
  };

  const handleSaveCashierAuth = async () => {
    if (!cashierUser.trim()) {
      alert('Por favor, informe o usuário de acesso ao Caixa.');
      return;
    }
    if (!cashierPass) {
      alert('Por favor, informe a senha de acesso ao Caixa.');
      return;
    }

    setIsSavingCashierAuth(true);
    const result = await updateCashierConfig({
      username: cashierUser.trim(),
      password: cashierPass,
      requireAuth: cashierRequireAuth,
    });
    setIsSavingCashierAuth(false);

    if (result.success) {
      alert('Credenciais da aba do Caixa atualizadas com sucesso!');
    } else {
      alert('Erro ao salvar credenciais do caixa: ' + (result.error || 'Tente novamente'));
    }
  };

  const handleModeChange = (mode: 'browser' | 'bluetooth') => {
    setPrintMode(mode);
  };

  const handleConnectBluetooth = async () => {
    const res = await handleConnectBtContext();
    if (res.success) {
      alert('Impressora conectada com sucesso via Web Bluetooth!');
    } else {
      alert('Erro ao conectar impressora: ' + (res.error || 'Tente novamente'));
    }
  };

  const handleTestPrint = async () => {
    if (printMode === 'browser') {
      window.print();
      return;
    }

    const res = await runTestPrint('simple');
    if (res.success) {
      alert('Cupom de teste simples enviado com sucesso para a impressora!');
    } else {
      alert('Erro ao imprimir: ' + (res.error || 'Verifique a conexão Bluetooth'));
    }
  };

  const handleTestPrintTwoCopies = async () => {
    if (printMode === 'browser') {
      window.print();
      return;
    }

    const res = await runTestPrint('complete');
    if (res.success) {
      alert('Teste de 2 vias (Cliente e Produção) enviado para a impressora Bluetooth com sucesso!');
    } else {
      alert('Erro ao imprimir 2 vias: ' + (res.error || 'Verifique a conexão Bluetooth'));
    }
  };

  const handleDownloadBackup = async () => {
    if (!window.confirm("Deseja gerar e baixar um arquivo de backup com todos os dados atuais?")) return;
    setIsDownloadingBackup(true);
    try {
      const collectionsToBackup = ['products', 'orders', 'bills', 'tables', 'cashierSessions', 'settings'];
      const backupData: Record<string, any[]> = {};
      
      for (const colName of collectionsToBackup) {
        const querySnapshot = await getDocs(collection(db, colName));
        const colData: any[] = [];
        querySnapshot.forEach((docSnap) => {
          colData.push({ id: docSnap.id, ...docSnap.data() });
        });
        backupData[colName] = colData;
      }

      const backupDataStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([backupDataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_caixa_pdv_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
    } catch (error) {
      console.error('Erro ao baixar backup:', error);
      alert('Erro ao realizar o backup.');
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-12">
      <div className="flex items-center gap-3 mb-6">
        <div className="bg-gray-800 p-2 rounded-lg">
          <Settings className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-3xl font-bold text-gray-800">Configurações</h1>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-4 border-b pb-4">
          <Store className="w-6 h-6 text-gray-500" />
          Configurações da Loja
        </h2>

        {/* Logo Oficial da Marca */}
        <div className="flex items-center gap-4 p-4 bg-gray-900 text-white rounded-xl mb-6 border border-gray-800">
          <img
            src="/logo.png"
            alt="Logo Alambari Defumados"
            className="w-16 h-16 rounded-full object-cover border-2 border-red-500 shadow-md shrink-0"
            referrerPolicy="no-referrer"
          />
          <div>
            <span className="text-xs uppercase tracking-wider font-bold text-red-400 block">Identidade Visual & Logotipo</span>
            <h3 className="text-lg font-black text-white">Alambari Defumados</h3>
            <p className="text-xs text-gray-300">
              Logotipo oficial ativo no menu lateral, cabeçalhos, cardápio digital e propostas de orçamento.
            </p>
          </div>
        </div>

        <div className="max-w-md space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1">
              Link do seu Cardápio Digital
            </label>
            <div className="flex items-center gap-2 mb-4">
              <input
                type="text"
                readOnly
                value={`${window.location.origin}/#/cardapio`}
                className="flex-1 border-2 border-gray-200 bg-gray-50 rounded-lg p-3 text-sm outline-none text-gray-500"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(`${window.location.origin}/#/cardapio`);
                  alert('Link copiado!');
                }}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 p-3 rounded-lg border-2 border-gray-200 transition-colors"
                title="Copiar Link"
              >
                <Copy className="w-5 h-5" />
              </button>
              <a
                href="#/cardapio"
                target="_blank"
                rel="noreferrer"
                className="bg-indigo-50 hover:bg-indigo-100 text-indigo-600 p-3 rounded-lg border-2 border-indigo-100 transition-colors"
                title="Abrir Cardápio"
              >
                <ExternalLink className="w-5 h-5" />
              </a>
            </div>
            <p className="text-xs text-gray-500 mb-6">
              Envie este link para seus clientes ou coloque na sua bio do Instagram.
            </p>

            <label className="block text-sm font-bold text-gray-700 mb-1">
              Número do WhatsApp (Pedidos)
            </label>
            <input
              type="text"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="Ex: 5511999999999"
              className="w-full border-2 border-gray-200 rounded-lg p-3 text-sm focus:border-indigo-500 outline-none"
            />
            <p className="text-xs text-gray-500 mt-1 mb-4">
              Apenas números com DDD. Inclua o código do país (ex: 55 para o Brasil).
            </p>

            <label className="block text-sm font-bold text-gray-700 mb-1">
              Chave Pix (Para recebimentos e propostas de eventos)
            </label>
            <input
              type="text"
              value={pixKey}
              onChange={(e) => setPixKey(e.target.value)}
              placeholder="Ex: CNPJ, Telefone, E-mail ou Chave Aleatória"
              className="w-full border-2 border-gray-200 rounded-lg p-3 text-sm focus:border-indigo-500 outline-none"
            />
            <p className="text-xs text-gray-500 mt-1">
              Esta chave será incluída automaticamente nas propostas de orçamento de churrasco para cobrança do sinal.
            </p>
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={isSavingConfig}
            className="bg-indigo-600 text-white font-bold py-2 px-6 rounded-lg hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2"
          >
            {isSavingConfig ? 'Salvando...' : (
              <>
                <Save className="w-4 h-4" /> Salvar Configurações
              </>
            )}
          </button>
        </div>
      </div>

      {/* Regiões e Taxas de Entrega Pré-definidas - Criar, Alterar e Excluir */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-orange-100 text-orange-700 rounded-xl">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-gray-800">
                  Locais e Valores de Entrega (Delivery)
                </h2>
                <span className="bg-orange-100 text-orange-800 font-extrabold text-xs px-2.5 py-0.5 rounded-full">
                  {deliveryRegionsList.length} locais
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Crie novos locais, altere nomes e taxas, ou exclua regiões. As opções são sincronizadas no Delivery do caixa e no Cardápio Digital.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaultRegions}
              className="text-xs font-bold text-gray-600 hover:text-orange-700 bg-gray-100 hover:bg-gray-200 px-3 py-2 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
              title="Restaurar lista com as 12 regiões padrões originais"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restaurar Padrões
            </button>
            <button
              type="button"
              onClick={handleSaveDeliveryRegions}
              disabled={isSavingRegions}
              className="bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold px-4 py-2 rounded-lg shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSavingRegions ? (
                'Salvando...'
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" /> Salvar Alterações
                </>
              )}
            </button>
          </div>
        </div>

        {regionSavedMsg && (
          <div className="mb-4 p-3 bg-green-50 border border-green-200 text-green-800 rounded-xl text-xs font-bold flex items-center gap-2">
            <Check className="w-4 h-4 text-green-600" />
            Locais e valores de entrega atualizados e salvos com sucesso!
          </div>
        )}

        {/* Formulário para Criar Novo Local / Região */}
        <form
          onSubmit={handleAddNewRegion}
          className="bg-orange-50/60 border border-orange-200 rounded-2xl p-4 mb-6 shadow-2xs"
        >
          <div className="flex items-center gap-2 mb-3 text-orange-900 font-bold text-sm">
            <Plus className="w-4 h-4 text-orange-600" />
            <span>Cadastrar Novo Local / Região de Entrega</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-7">
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Nome do Local ou Bairro <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={newRegionName}
                  onChange={(e) => setNewRegionName(e.target.value)}
                  placeholder="Ex: Condomínio Bela Vista, Bairro Primavera..."
                  className="w-full bg-white border border-gray-200 rounded-xl pl-9 pr-3 py-2.5 text-sm font-semibold text-gray-800 focus:border-orange-500 outline-none"
                />
              </div>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Valor da Taxa (R$)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-500">
                  R$
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={newRegionFee}
                  onChange={(e) => setNewRegionFee(e.target.value)}
                  placeholder="0,00"
                  className="w-full bg-white border border-gray-200 rounded-xl pl-9 pr-3 py-2.5 text-sm font-black text-gray-800 focus:border-orange-500 outline-none"
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-2.5 px-4 rounded-xl text-sm transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Adicionar
              </button>
            </div>
          </div>
        </form>

        {/* Barra de Filtro e Título da Lista */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">
            Locais Cadastrados (Edite o nome ou valor diretamente nos campos abaixo):
          </span>
          <div className="relative max-w-xs w-full">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchRegionTerm}
              onChange={(e) => setSearchRegionTerm(e.target.value)}
              placeholder="Buscar local cadastrado..."
              className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-gray-800 focus:border-orange-500 outline-none"
            />
          </div>
        </div>

        {/* Lista de Locais Cadastrados com Edição de Nome, Valor e Exclusão */}
        {deliveryRegionsList.length === 0 ? (
          <div className="text-center py-8 bg-gray-50 rounded-xl border border-dashed border-gray-200 text-gray-500 text-sm">
            Nenhum local cadastrado. Utilize o formulário acima para adicionar locais de entrega.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {deliveryRegionsList
              .filter((region) =>
                searchRegionTerm.trim() === ''
                  ? true
                  : region.name.toLowerCase().includes(searchRegionTerm.toLowerCase())
              )
              .map((region) => (
                <div
                  key={region.id}
                  className="p-2.5 sm:p-3 rounded-xl border border-gray-200 bg-gray-50/60 hover:bg-white hover:border-orange-300 transition-all flex items-center gap-2 shadow-2xs"
                >
                  <MapPin className="w-4 h-4 text-orange-600 shrink-0" />
                  
                  {/* Nome do Local (Editável) */}
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      value={region.name}
                      onChange={(e) => handleUpdateRegionName(region.id, e.target.value)}
                      placeholder="Nome do local / bairro"
                      className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-bold text-gray-800 focus:border-orange-500 outline-none truncate"
                      title={region.name}
                    />
                  </div>

                  {/* Valor da Taxa (Editável) */}
                  <div className="relative w-24 sm:w-28 shrink-0">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">
                      R$
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.50"
                      value={region.fee === 0 ? '' : region.fee}
                      onChange={(e) => {
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        handleUpdateRegionFee(region.id, val);
                      }}
                      placeholder="0,00"
                      className="w-full bg-white border border-gray-200 rounded-lg pl-7 pr-2 py-1.5 text-right font-black text-xs sm:text-sm text-gray-800 focus:border-orange-500 outline-none"
                    />
                  </div>

                  {/* Botão de Excluir */}
                  <button
                    type="button"
                    onClick={() => handleRemoveRegion(region.id, region.name)}
                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                    title={`Excluir "${region.name}"`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
          </div>
        )}

        {/* Rodapé com Botão de Salvar Alterações */}
        <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-gray-500">
            * Clique em <strong>Salvar Alterações</strong> para aplicar os novos locais e preços em todo o sistema.
          </p>
          <button
            type="button"
            onClick={handleSaveDeliveryRegions}
            disabled={isSavingRegions}
            className="w-full sm:w-auto bg-orange-600 hover:bg-orange-700 text-white font-bold py-2.5 px-6 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-sm"
          >
            {isSavingRegions ? (
              'Salvando...'
            ) : (
              <>
                <Save className="w-4 h-4" /> Salvar Alterações
              </>
            )}
          </button>
        </div>
      </div>

      {/* Segurança & Senha da Aba do Caixa */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-red-100 text-red-700 rounded-lg">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-800">
                Segurança & Senha da Aba do Caixa
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Proteja a visualização financeira, saldos e fechamento de caixa com usuário e senha.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-xs font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${
                cashierRequireAuth
                  ? 'bg-red-100 text-red-800 border border-red-200'
                  : 'bg-gray-100 text-gray-600 border border-gray-200'
              }`}
            >
              {cashierRequireAuth ? 'Proteção Ativa' : 'Acesso Livre'}
            </span>
            {cashierRequireAuth && (
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${
                  isCashierAuthed
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-amber-100 text-amber-800 border border-amber-200'
                }`}
              >
                {isCashierAuthed ? 'Sessão Liberada' : 'Bloqueado'}
              </span>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {/* Toggle de Ativação */}
          <div className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-200">
            <div>
              <p className="text-sm font-bold text-gray-800">
                Exigir usuário e senha para abrir a aba do Caixa
              </p>
              <p className="text-xs text-gray-500 mt-0.5">
                Quando ativado, qualquer pessoa que clicar em "Caixa" precisará informar as credenciais abaixo para ver os dados.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-4">
              <input
                type="checkbox"
                checked={cashierRequireAuth}
                onChange={(e) => setCashierRequireAuth(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-600"></div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            {/* Campo Usuário */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                Usuário de Acesso ao Caixa
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={cashierUser}
                  onChange={(e) => setCashierUser(e.target.value)}
                  placeholder="Ex: caixa ou gerente"
                  className="w-full pl-9 pr-3 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-semibold text-gray-900 focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>
              <p className="text-[11px] text-gray-500">
                Identificador digitado no momento do login (padrão: <span className="font-semibold">caixa</span>).
              </p>
            </div>

            {/* Campo Senha */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                Senha de Acesso ao Caixa
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                  <Key className="w-4 h-4" />
                </div>
                <input
                  type={showCashierPass ? 'text' : 'password'}
                  value={cashierPass}
                  onChange={(e) => setCashierPass(e.target.value)}
                  placeholder="Digite a senha"
                  className="w-full pl-9 pr-10 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-semibold text-gray-900 focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowCashierPass(!showCashierPass)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 transition-colors"
                  title={showCashierPass ? 'Ocultar senha' : 'Ver senha'}
                >
                  {showCashierPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-gray-500">
                Senha exigida para destravar o painel (padrão: <span className="font-semibold">1234</span>).
              </p>
            </div>
          </div>

          {/* Botões de Ação */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveCashierAuth}
                disabled={isSavingCashierAuth}
                className="bg-red-600 hover:bg-red-700 active:scale-95 text-white font-bold py-2.5 px-6 rounded-lg transition-all flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isSavingCashierAuth ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Salvar Senha do Caixa</span>
              </button>

              {cashierRequireAuth && isCashierAuthed && (
                <button
                  type="button"
                  onClick={() => {
                    lockCashier();
                    alert('Aba do Caixa bloqueada! Agora será exigido usuário e senha para acessá-la.');
                  }}
                  className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2.5 px-4 rounded-lg transition-colors flex items-center gap-1.5 text-sm cursor-pointer"
                  title="Bloquear agora para testar a tela de senha"
                >
                  <Lock className="w-4 h-4 text-red-500" />
                  <span>Bloquear Caixa Agora</span>
                </button>
              )}
            </div>

            <p className="text-xs text-gray-400 italic">
              * Salvo no banco de dados da loja em tempo real.
            </p>
          </div>
        </div>
      </div>

      {/* Notificações Push & Alertas em Tempo Real */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 mb-5">
          <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
            <Bell className="w-6 h-6 text-red-600" />
            Notificações Push & Alertas em Tempo Real
          </h2>
          <span
            className={`text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider self-start sm:self-auto ${
              permission === 'granted'
                ? 'bg-green-100 text-green-800 border border-green-300'
                : permission === 'denied'
                ? 'bg-red-100 text-red-800 border border-red-300'
                : 'bg-amber-100 text-amber-800 border border-amber-300'
            }`}
          >
            {permission === 'granted'
              ? 'Push Ativo no Navegador'
              : permission === 'denied'
              ? 'Bloqueado no Navegador'
              : 'Permissão Pendente'}
          </span>
        </div>

        <p className="text-sm text-gray-600 mb-5">
          Configure avisos automáticos na tela e sons de campainha sempre que chegarem novos pedidos de delivery ou quando clientes e garçons registrarem pedidos em mesas.
        </p>

        {/* Status e Ação de Permissão */}
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 mb-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {permission === 'granted' ? (
                <CheckCircle2 className="w-6 h-6 text-green-600 shrink-0 mt-0.5" />
              ) : permission === 'denied' ? (
                <AlertTriangle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
              ) : (
                <HelpCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div>
                <h3 className="font-bold text-sm text-gray-900">
                  {permission === 'granted'
                    ? 'Permissão Concedida com Sucesso'
                    : permission === 'denied'
                    ? 'Notificações Bloqueadas no Navegador'
                    : 'Permissão Não Concedida Ainda'}
                </h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  {permission === 'granted'
                    ? 'O sistema exibirá notificações na área de trabalho e no celular mesmo se você estiver em outra aba.'
                    : permission === 'denied'
                    ? 'O navegador bloqueou as notificações. Para reativar, clique no ícone de ajustes/cadeado na barra de endereço do navegador e mude Notificações para "Permitir".'
                    : 'Clique no botão ao lado para solicitar a permissão do navegador.'}
                </p>
              </div>
            </div>

            {permission !== 'granted' && isSupported && (
              <button
                onClick={() => requestPermission()}
                className="bg-red-600 hover:bg-red-700 text-white font-bold text-sm px-5 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-2 shrink-0 shadow-sm"
              >
                <Bell className="w-4 h-4" />
                {permission === 'denied' ? 'Tentar Reativar' : 'Ativar Notificações'}
              </button>
            )}
          </div>
        </div>

        {/* Toggles de Preferências */}
        <div className="grid sm:grid-cols-3 gap-4 mb-6">
          {/* Toggle Delivery */}
          <div className="border border-gray-200 rounded-xl p-4 flex flex-col justify-between hover:border-gray-300 transition-colors bg-white">
            <div className="flex items-center justify-between mb-2">
              <div className="p-2 rounded-lg bg-red-50 text-red-600">
                <Truck className="w-5 h-5" />
              </div>
              <input
                type="checkbox"
                checked={notifSettings.notifyDelivery}
                onChange={(e) =>
                  updateNotifSettings({ notifyDelivery: e.target.checked })
                }
                className="w-5 h-5 text-red-600 rounded focus:ring-red-500 cursor-pointer"
              />
            </div>
            <div>
              <h3 className="font-bold text-sm text-gray-900">Pedidos Delivery</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Alerta instantâneo quando um cliente pedir online ou no balcão delivery.
              </p>
            </div>
          </div>

          {/* Toggle Mesas */}
          <div className="border border-gray-200 rounded-xl p-4 flex flex-col justify-between hover:border-gray-300 transition-colors bg-white">
            <div className="flex items-center justify-between mb-2">
              <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
                <Coffee className="w-5 h-5" />
              </div>
              <input
                type="checkbox"
                checked={notifSettings.notifyMesas}
                onChange={(e) =>
                  updateNotifSettings({ notifyMesas: e.target.checked })
                }
                className="w-5 h-5 text-amber-600 rounded focus:ring-amber-500 cursor-pointer"
              />
            </div>
            <div>
              <h3 className="font-bold text-sm text-gray-900">Mesas Pendentes</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Alerta quando novas mesas forem abertas ou novos cortes forem pedidos.
              </p>
            </div>
          </div>

          {/* Toggle Som */}
          <div className="border border-gray-200 rounded-xl p-4 flex flex-col justify-between hover:border-gray-300 transition-colors bg-white">
            <div className="flex items-center justify-between mb-2">
              <div className="p-2 rounded-lg bg-green-50 text-green-600">
                {notifSettings.soundEnabled ? (
                  <Volume2 className="w-5 h-5" />
                ) : (
                  <VolumeX className="w-5 h-5" />
                )}
              </div>
              <input
                type="checkbox"
                checked={notifSettings.soundEnabled}
                onChange={(e) =>
                  updateNotifSettings({ soundEnabled: e.target.checked })
                }
                className="w-5 h-5 text-green-600 rounded focus:ring-green-500 cursor-pointer"
              />
            </div>
            <div>
              <h3 className="font-bold text-sm text-gray-900">Campainha Sonora</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Sintetizador de áudio integrado (não falha e não precisa de internet).
              </p>
            </div>
          </div>
        </div>

        {/* Botões de Teste */}
        <div className="pt-4 border-t flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mr-2">
            Disparar Teste:
          </span>
          <button
            onClick={() => testNotification('delivery')}
            className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold py-2 px-4 rounded-lg flex items-center gap-1.5 transition-colors"
          >
            <Play className="w-3.5 h-3.5 text-red-600" />
            Testar Alerta Delivery
          </button>
          <button
            onClick={() => testNotification('mesa')}
            className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold py-2 px-4 rounded-lg flex items-center gap-1.5 transition-colors"
          >
            <Play className="w-3.5 h-3.5 text-amber-600" />
            Testar Alerta Mesa
          </button>
        </div>
      </div>

      {/* Modo Tela Cheia (Fullscreen) */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                Modo Tela Cheia (Fullscreen)
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Amplie a área de visualização e elimine as barras do navegador para operar o PDV como um terminal dedicado.
              </p>
            </div>
          </div>
          <div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider ${
                isFullscreen
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : 'bg-gray-100 text-gray-600 border border-gray-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isFullscreen ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
                }`}
              />
              {isFullscreen ? 'Tela Cheia Ativada' : 'Modo Janela Padrão'}
            </span>
          </div>
        </div>

        {fullscreenError && (
          <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded-lg text-xs flex items-center justify-between">
            <span>{fullscreenError}</span>
            <button
              onClick={clearFullscreenError}
              className="text-amber-900 font-bold hover:underline ml-2"
            >
              Fechar
            </button>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-4 mb-6">
          {/* Card Ação Direta */}
          <div className="border border-gray-200 rounded-xl p-4 bg-gradient-to-br from-gray-50 to-white flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-2">
                {isFullscreen ? (
                  <Minimize2 className="w-5 h-5 text-indigo-600" />
                ) : (
                  <Maximize2 className="w-5 h-5 text-indigo-600" />
                )}
                <h3 className="font-bold text-gray-800 text-sm">
                  {isFullscreen ? 'Sair do Modo Tela Cheia' : 'Ativar Modo Tela Cheia Agora'}
                </h3>
              </div>
              <p className="text-xs text-gray-600 mb-4">
                {isFullscreen
                  ? 'O sistema está ocupando 100% da sua tela sem distrações. Clique no botão abaixo ou aperte a tecla ESC para restaurar o tamanho normal.'
                  : 'Ocupe todo o monitor ou tablet, facilitando a navegação nos botões de mesas, pedidos e caixa.'}
              </p>
            </div>

            <button
              onClick={toggleFullscreen}
              className={`w-full py-2.5 px-4 rounded-lg font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer ${
                isFullscreen
                  ? 'bg-gray-800 hover:bg-gray-900 text-white'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-4 h-4" /> Restaurar Janela Normal (Sair da Tela Cheia)
                </>
              ) : (
                <>
                  <Maximize2 className="w-4 h-4" /> Entrar em Modo Tela Cheia
                </>
              )}
            </button>
          </div>

          {/* Card Ativação Automática */}
          <div className="border border-gray-200 rounded-xl p-4 bg-gradient-to-br from-gray-50 to-white flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-gray-800 text-sm flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  Tela Cheia Automática no PDV
                </h3>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoFullscreenEnabled}
                    onChange={(e) => setAutoFullscreenEnabled(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>
              <p className="text-xs text-gray-600 mb-3">
                Quando ativado, o sistema entra em tela cheia automaticamente logo no primeiro clique que o operador der na tela.
              </p>
            </div>
            <div className="bg-indigo-50/70 border border-indigo-100 rounded-lg p-2.5 text-[11px] text-indigo-900">
              💡 <b>Ideal para caixa dedicado:</b> Evita que atendentes vejam abas do navegador ou percam foco das vendas.
            </div>
          </div>
        </div>

        {/* Guia de Atalhos & Dicas */}
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-xs text-gray-700 space-y-2">
          <p className="font-bold text-gray-800 flex items-center gap-1.5">
            <Info className="w-4 h-4 text-indigo-600" />
            Dicas & Atalhos de Teclado
          </p>
          <div className="grid sm:grid-cols-3 gap-2 pt-1 text-[11px]">
            <div className="bg-white p-2.5 rounded-lg border border-gray-200">
              <span className="font-black text-gray-900 bg-gray-100 px-1.5 py-0.5 rounded border border-gray-300 mr-1.5">
                F11
              </span>
              <span className="text-gray-600">Atalho nativo universal para tela cheia em Windows e Linux.</span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-gray-200">
              <span className="font-black text-gray-900 bg-gray-100 px-1.5 py-0.5 rounded border border-gray-300 mr-1.5">
                Esc
              </span>
              <span className="text-gray-600">Sai do modo tela cheia a qualquer momento.</span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-gray-200">
              <span className="font-black text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200 mr-1.5">
                PWA / App
              </span>
              <span className="text-gray-600">Em celulares e tablets, use "Adicionar à Tela de Início" no navegador.</span>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-4 border-b pb-4">
          <PrinterIcon className="w-6 h-6 text-gray-500" />
          Configurações de Impressora
        </h2>

        <div className="grid md:grid-cols-2 gap-6">
          <div 
            onClick={() => handleModeChange('browser')}
            className={`cursor-pointer rounded-xl border-2 p-5 transition-all ${
              printMode === 'browser' 
                ? 'border-indigo-500 bg-indigo-50' 
                : 'border-gray-200 hover:border-gray-300'
            }`}
          >
            <div className="flex items-center gap-3 mb-3">
              <Printer className={`w-6 h-6 ${printMode === 'browser' ? 'text-indigo-600' : 'text-gray-400'}`} />
              <h3 className="font-bold text-gray-800">Impressão Padrão (Navegador)</h3>
            </div>
            <p className="text-sm text-gray-600">
              Abre a tela de impressão do navegador padrão (como impressoras USB, Rede, ou PDF).
            </p>
          </div>

          <div 
            onClick={() => handleModeChange('bluetooth')}
            className={`cursor-pointer rounded-xl border-2 p-5 transition-all ${
              printMode === 'bluetooth' 
                ? 'border-indigo-500 bg-indigo-50' 
                : 'border-gray-200 hover:border-gray-300'
            }`}
          >
            <div className="flex items-center gap-3 mb-3">
              <Bluetooth className={`w-6 h-6 ${printMode === 'bluetooth' ? 'text-indigo-600' : 'text-gray-400'}`} />
              <h3 className="font-bold text-gray-800">Impressora Bluetooth Térmica</h3>
            </div>
            <p className="text-sm text-gray-600 mb-4">
              Conexão direta a uma impressora térmica portátil ESC/POS via Bluetooth para imprimir cupons instantaneamente.
            </p>

            {printMode === 'bluetooth' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-gray-200">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                    <span className="text-xs font-bold text-gray-800">
                      {isConnected ? `Conectada: ${deviceName || 'Impressora Térmica'}` : 'Nenhuma impressora conectada'}
                    </span>
                  </div>
                  {isConnected && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDisconnectBt();
                      }}
                      className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer"
                    >
                      Desconectar
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleConnectBluetooth();
                  }}
                  disabled={isLoading}
                  className="w-full bg-blue-600 text-white font-bold py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-xs cursor-pointer text-xs sm:text-sm"
                >
                  <Bluetooth className="w-4 h-4" />
                  {isLoading ? 'Buscando...' : isConnected ? 'Conectar Outra Impressora' : 'Buscar e Conectar Impressora Bluetooth'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Seleção de Largura da Bobina (58mm vs 80mm) */}
        <div className="mt-6 p-4 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-bold text-gray-900 text-sm">Largura do Papel da Impressora Térmica</h4>
            <p className="text-xs text-gray-500 mt-0.5">
              Ajusta o número de colunas por linha para o formato exato da sua bobina.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaperWidth('58mm')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                paperWidth === '58mm'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
              }`}
            >
              Bobina 58mm (32 colunas)
            </button>
            <button
              type="button"
              onClick={() => setPaperWidth('80mm')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                paperWidth === '80mm'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
              }`}
            >
              Bobina 80mm (48 colunas)
            </button>
          </div>
        </div>

        {/* Configuração de Vias de Impressão */}
        <div className="mt-6 p-5 bg-gradient-to-r from-amber-50/50 to-orange-50/50 rounded-2xl border border-amber-200/80">
          <div className="flex items-center gap-2 mb-3">
            <Receipt className="w-5 h-5 text-amber-700" />
            <h4 className="font-bold text-gray-900 text-sm">Vias de Impressão do Pedido (Cliente e Cozinha)</h4>
          </div>
          <p className="text-xs text-gray-600 mb-4">
            Escolha quais vias serão impressas na finalização do pedido. Cada via sai como um cupom separado com corte e espaçamento próprio para destacar facilmente.
          </p>

          <div className="grid sm:grid-cols-2 gap-3 mb-2">
            <label className="flex items-start gap-3 p-3 bg-white rounded-xl border border-amber-200 cursor-pointer hover:bg-amber-50/50 transition-colors">
              <input
                type="checkbox"
                checked={printCopiesCustomer}
                onChange={(e) => {
                  setPrintCopiesCustomer(e.target.checked);
                  localStorage.setItem('printCopiesCustomer', String(e.target.checked));
                }}
                className="w-4 h-4 mt-0.5 text-amber-600 rounded focus:ring-amber-500"
              />
              <div className="text-xs">
                <span className="font-bold text-gray-800 block text-sm">1. Via do Cliente</span>
                <span className="text-gray-500">Cupom para o cliente com resumo dos itens, subtotais, taxa/desconto, forma de pagamento e agradecimento.</span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 bg-white rounded-xl border border-amber-200 cursor-pointer hover:bg-amber-50/50 transition-colors">
              <input
                type="checkbox"
                checked={printCopiesProduction}
                onChange={(e) => {
                  setPrintCopiesProduction(e.target.checked);
                  localStorage.setItem('printCopiesProduction', String(e.target.checked));
                }}
                className="w-4 h-4 mt-0.5 text-amber-600 rounded focus:ring-amber-500"
              />
              <div className="text-xs">
                <span className="font-bold text-gray-800 block text-sm">2. Via da Produção (Cozinha)</span>
                <span className="text-gray-500">Comanda operacional para a cozinha/churrasqueira com SENHA/MESA em destaque, itens para preparo e observações.</span>
              </div>
            </label>
          </div>

          <div className="mt-4 pt-4 border-t border-amber-200/70">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-white rounded-xl border border-amber-200">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-100 text-amber-700 rounded-lg shrink-0 mt-0.5">
                  <Coffee className="w-4 h-4" />
                </div>
                <div className="text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-gray-900 text-sm">
                      Imprimir somente a Via da Cozinha ao lançar pedido na Mesa
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider ${
                        tablePrintKitchenOnly
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {tablePrintKitchenOnly ? 'Ativado' : 'Desativado'}
                    </span>
                    {tablePrintOptSaved && (
                      <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Salvo
                      </span>
                    )}
                  </div>
                  <p className="text-gray-500 mt-1">
                    Quando ativado, ao lançar ou salvar novos itens em uma mesa, imprime automaticamente apenas a comanda da cozinha (Via da Produção), sem imprimir a via do cliente.
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer shrink-0 self-end sm:self-center">
                <input
                  type="checkbox"
                  checked={tablePrintKitchenOnly}
                  disabled={isSavingTablePrintOpt}
                  onChange={async (e) => {
                    const nextVal = e.target.checked;
                    setIsSavingTablePrintOpt(true);
                    setTablePrintOptSaved(false);
                    const res = await updateSettings({ tablePrintKitchenOnly: nextVal });
                    setIsSavingTablePrintOpt(false);
                    if (res.success) {
                      setTablePrintOptSaved(true);
                      setTimeout(() => setTablePrintOptSaved(false), 2500);
                    } else {
                      alert(res.error || 'Erro ao salvar configuração.');
                    }
                  }}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
              </label>
            </div>
          </div>
        </div>

        <div className="mt-8 border-t pt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            onClick={handleTestPrint}
            className="w-full sm:w-auto bg-gray-100 text-gray-800 font-bold px-5 py-2.5 rounded-xl hover:bg-gray-200 transition-colors text-sm border border-gray-300"
          >
            Imprimir Teste Rápido (1 Via)
          </button>
          <button
            onClick={handleTestPrintTwoCopies}
            className="w-full sm:w-auto bg-amber-600 text-white font-bold px-6 py-2.5 rounded-xl hover:bg-amber-700 transition-colors text-sm shadow-sm flex items-center justify-center gap-2"
          >
            <Receipt className="w-4 h-4" />
            Testar Impressão Completa (Via Cliente + Via Produção)
          </button>
        </div>

        <div className="mt-6 bg-blue-50 text-blue-800 p-4 rounded-lg flex gap-3 items-start text-sm">
          <Info className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold mb-1">Como funciona a Impressão Bluetooth?</p>
            <p>
              Por questões de segurança, a impressora deve ser conectada **sempre que você abrir a página**.<br/><br/>
              <b>Atenção Celulares:</b> A Apple (iPhone/iPad) <u>bloqueia</u> totalmente o Bluetooth no navegador. No Android, costuma funcionar pelo Google Chrome. Se seu celular não suporta, selecione a <b>Impressão Padrão</b> e instale um app gerenciador de impressão da sua impressora (como o <i>RawBT</i> no Android) e compartilhe a página/PDF com ele.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-4 border-b pb-4">
          <Shield className="w-6 h-6 text-emerald-500" />
          Backup e Segurança
        </h2>

        <div className="max-w-md space-y-4">
          <p className="text-sm text-gray-600 mb-4">
            Faça o download de todos os dados do sistema (vendas, produtos, contas, sessões de caixa) em formato JSON para fins de backup e segurança. Recomendamos realizar backups periodicamente.
          </p>

          <button
            onClick={handleDownloadBackup}
            disabled={isDownloadingBackup}
            className="bg-emerald-600 text-white font-bold py-3 px-6 rounded-lg hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 w-full sm:w-auto"
          >
            {isDownloadingBackup ? (
              'Gerando Backup...'
            ) : (
              <>
                <Download className="w-5 h-5" /> Baixar Backup dos Dados
              </>
            )}
          </button>
        </div>
      </div>

    </div>
  );
}
