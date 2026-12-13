type ConnectionListener = (connected: boolean, deviceName: string | null) => void;

export class BluetoothPrinter {
  private device: BluetoothDevice | null = null;
  private server: BluetoothRemoteGATTServer | null = null;
  private characteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private listeners: Set<ConnectionListener> = new Set();

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  addConnectionListener(fn: ConnectionListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(connected: boolean) {
    const name = this.getDeviceName();
    this.listeners.forEach((fn) => {
      try {
        fn(connected, name);
      } catch (err) {
        console.error('Error in printer connection listener:', err);
      }
    });
  }

  getDeviceName(): string | null {
    return this.device?.name || null;
  }

  async connect(): Promise<boolean> {
    try {
      if (!this.isSupported()) {
        throw new Error(
          'Navegador não suporta Web Bluetooth API. No iPhone/iPad essa função é bloqueada pela Apple (utilize "Impressão Padrão"). Em computadores e Android, utilize o Google Chrome ou Edge.'
        );
      }

      // Serviços comuns de impressoras térmicas ESC/POS (58mm e 80mm portáteis e de bancada)
      const knownServices = [
        '000018f0-0000-1000-8000-00805f9b34fb', // Standard 16-bit 0x18F0 ESC/POS
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Mini POS Bluetooth
        '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent (POS-58)
        '0000fff0-0000-1000-8000-00805f9b34fb', // Goojprt / POS-5802 / PeriPage (0xFFF0)
        '0000ae00-0000-1000-8000-00805f9b34fb', // MPT-II / Chinese Portable (0xAE00)
        '0000ae30-0000-1000-8000-00805f9b34fb', // 0xAE30
        '0000e0ff-0000-1000-8000-00805f9b34fb', // 0xE0FF
        '0000ff00-0000-1000-8000-00805f9b34fb', // 0xFF00
        '0000af30-0000-1000-8000-00805f9b34fb', // 0xAF30
        '0000fee7-0000-1000-8000-00805f9b34fb', // Tencent IoT Thermal
        '00001101-0000-1000-8000-00805f9b34fb', // SPP Serial Port Profile
      ];

      this.device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: knownServices,
      });

      // Configura listener de desconexão automática
      this.device.addEventListener('gattserverdisconnected', () => {
        this.server = null;
        this.characteristic = null;
        this.notify(false);
      });

      this.server = (await this.device.gatt?.connect()) || null;
      if (!this.server) {
        throw new Error('Não foi possível conectar ao servidor GATT da impressora');
      }

      // Procura primeiro pelos serviços conhecidos
      let foundWritable: BluetoothRemoteGATTCharacteristic | null = null;

      for (const sUuid of knownServices) {
        try {
          const service = await this.server.getPrimaryService(sUuid);
          const chars = await service.getCharacteristics();
          const writable = chars.find(
            (c) => c.properties.write || c.properties.writeWithoutResponse
          );
          if (writable) {
            foundWritable = writable;
            break;
          }
        } catch (_) {}
      }

      // Se não encontrou nos serviços específicos, varre todos os serviços disponíveis
      if (!foundWritable) {
        try {
          const services = await this.server.getPrimaryServices();
          for (const s of services) {
            try {
              const chars = await s.getCharacteristics();
              const writable = chars.find(
                (c) => c.properties.write || c.properties.writeWithoutResponse
              );
              if (writable) {
                foundWritable = writable;
                break;
              }
            } catch (_) {}
          }
        } catch (_) {}
      }

      if (!foundWritable) {
        throw new Error(
          'Impressora conectada, mas nenhuma porta de escrita compatível foi encontrada.'
        );
      }

      this.characteristic = foundWritable;
      this.notify(true);
      return true;
    } catch (error) {
      console.error('Bluetooth connection error:', error);
      this.notify(false);
      throw error;
    }
  }

  isConnected(): boolean {
    return Boolean(this.device && this.device.gatt?.connected && this.characteristic);
  }

  /**
   * Imprime um texto genérico ou cupom individual com avanço de papel e comando de corte
   */
  async print(text: string, options?: { cut?: boolean; feedLines?: number }) {
    await this.printTicket(text, options);
  }

  /**
   * Envia uma via individual para a impressora térmica com inicialização, quebra de página e corte
   */
  async printTicket(text: string, options?: { cut?: boolean; feedLines?: number }) {
    if (!this.characteristic) {
      throw new Error('Impressora não conectada');
    }

    const encoder = new TextEncoder();
    // Normaliza acentuações para caracteres ASCII compatíveis com ESC/POS
    const normalizedText = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    const feedCount = options?.feedLines ?? 5;
    const feedStr = '\n'.repeat(feedCount);

    // ESC/POS Comandos:
    // ESC @: [0x1B, 0x40] Inicializar impressora
    const initCmd = new Uint8Array([0x1B, 0x40]);
    const textData = encoder.encode(normalizedText + feedStr);

    // GS V 65 0: corte de papel com avanço
    const cutCmd = options?.cut !== false
      ? new Uint8Array([0x1D, 0x56, 0x41, 0x00])
      : new Uint8Array([]);

    try {
      await this.sendChunks(initCmd);
      await this.sendChunks(textData);
      if (cutCmd.length > 0) {
        await this.sendChunks(cutCmd);
      }
    } catch (e) {
      console.error(e);
      throw e;
    }
  }

  /**
   * Imprime as vias do pedido: VIA DO CLIENTE e VIA DA PRODUÇÃO separadamente,
   * executando corte de papel e avanço entre cada uma delas.
   */
  async printOrder(order: any, options?: {
    customerOnly?: boolean;
    productionOnly?: boolean;
    printCustomer?: boolean;
    printProduction?: boolean;
    feedLines?: number;
  }) {
    if (order.isCashierReport) {
      const text = formatCashierReportText(order);
      await this.printTicket(text, { cut: true, feedLines: 5 });
      return;
    }

    if (order.isPreBill || order.isPreConta) {
      const text = formatTablePreBillText(order);
      await this.printTicket(text, { cut: true, feedLines: 5 });
      return;
    }

    const shouldPrintCustomer = options?.customerOnly
      ? true
      : options?.productionOnly
      ? false
      : (options?.printCustomer ?? true);

    const shouldPrintProduction = options?.productionOnly
      ? true
      : options?.customerOnly
      ? false
      : (options?.printProduction ?? true);

    // 1. VIA DO CLIENTE
    if (shouldPrintCustomer) {
      const customerText = formatCustomerReceiptText(order);
      await this.printTicket(customerText, { cut: true, feedLines: 5 });
    }

    // Intervalo de segurança para corte físico e resfriamento térmico
    if (shouldPrintCustomer && shouldPrintProduction) {
      await new Promise(resolve => setTimeout(resolve, 450));
    }

    // 2. VIA DA PRODUÇÃO
    if (shouldPrintProduction) {
      const productionText = formatProductionReceiptText(order);
      await this.printTicket(productionText, { cut: true, feedLines: 5 });
    }
  }

  private async sendChunks(data: Uint8Array) {
    if (!this.characteristic) return;
    // Chunk size de 100 bytes previne estouro de buffer BLE GATT em impressoras portáteis
    const CHUNK_SIZE = 100;
    for (let i = 0; i < data.length; i += CHUNK_SIZE) {
      const chunk = data.slice(i, i + CHUNK_SIZE);
      if (this.characteristic.properties.writeWithoutResponse && !this.characteristic.properties.write) {
        // @ts-ignore
        if (typeof this.characteristic.writeValueWithoutResponse === 'function') {
          // @ts-ignore
          await this.characteristic.writeValueWithoutResponse(chunk);
        } else {
          await this.characteristic.writeValue(chunk);
        }
      } else {
        await this.characteristic.writeValue(chunk);
      }
      // Pequeno delay entre pacotes para evitar buffer overflow da serial térmica
      if (data.length > CHUNK_SIZE) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    }
  }

  disconnect() {
    if (this.device && this.device.gatt?.connected) {
      try {
        this.device.gatt.disconnect();
      } catch (err) {
        console.error('Error disconnecting printer:', err);
      }
    }
    this.device = null;
    this.server = null;
    this.characteristic = null;
    this.notify(false);
  }
}

export const thermalPrinter = new BluetoothPrinter();

// Standard ESC/POS Control Codes
export const ESC_POS = {
  RESET: '\x1B@',
  ALIGN_LEFT: '\x1Ba\x00',
  ALIGN_CENTER: '\x1Ba\x01',
  ALIGN_RIGHT: '\x1Ba\x02',
  BOLD_ON: '\x1BE\x01',
  BOLD_OFF: '\x1BE\x00',
  // ESC ! n: bit 3 = bold (8), bit 4 = double height (16), bit 5 = double width (32) => 0x38 (56)
  DOUBLE_SIZE_BOLD: '\x1B!\x38',
  DOUBLE_HEIGHT: '\x1B!\x10',
  DOUBLE_WIDTH: '\x1B!\x20',
  NORMAL: '\x1B!\x00',
};

/**
 * Formata o número da senha para exibição com destaque (preenche com zeros se numérico < 100, ex: 042)
 */
export function formatPasswordDisplay(pwd: any): string {
  if (pwd === undefined || pwd === null || pwd === '') return '';
  const str = String(pwd).trim();
  const num = parseInt(str, 10);
  if (!isNaN(num) && num > 0 && num < 100 && !str.startsWith('0')) {
    return str.padStart(3, '0');
  }
  return str;
}

/**
 * Bloco com destaque visual máximo para a Senha na VIA DO CLIENTE (impressão térmica Bluetooth)
 */
export function formatCustomerSenhaHighlight(password?: any, tableNumber?: any): string {
  const pwdStr = formatPasswordDisplay(password);
  const tableStr = tableNumber ? String(tableNumber).trim() : '';

  if (!pwdStr && !tableStr) return '';

  let block = '';
  block += `${ESC_POS.ALIGN_CENTER}`;
  block += `================================\n`;

  if (pwdStr) {
    block += `${ESC_POS.BOLD_ON}      >>> SUA SENHA <<<         \n${ESC_POS.BOLD_OFF}`;
    block += `--------------------------------\n`;
    block += `${ESC_POS.DOUBLE_SIZE_BOLD}SENHA: ${pwdStr}${ESC_POS.NORMAL}\n`;
    block += `--------------------------------\n`;
  }

  if (tableStr) {
    block += `${ESC_POS.BOLD_ON}           MESA ${tableStr}           \n${ESC_POS.BOLD_OFF}`;
  }

  block += `================================\n`;
  block += `${ESC_POS.ALIGN_LEFT}`;
  return block;
}

/**
 * Bloco com destaque visual máximo para a Senha e Mesa na VIA DA PRODUÇÃO / COZINHA
 */
export function formatProductionSenhaHighlight(password?: any, tableNumber?: any, orderType?: string, isRetirada?: boolean): string {
  const pwdStr = formatPasswordDisplay(password);
  const tableStr = tableNumber ? String(tableNumber).trim() : '';
  const typeStr = isRetirada ? 'RETIRADA' : orderType === 'delivery' ? 'DELIVERY' : orderType === 'mesa' ? 'MESA' : 'BALCAO';

  let block = '';
  block += `${ESC_POS.ALIGN_CENTER}`;
  block += `################################\n`;
  block += `################################\n`;
  block += `${ESC_POS.BOLD_ON}   *** CONTROLE DE PEDIDO ***   \n${ESC_POS.BOLD_OFF}`;
  block += `--------------------------------\n`;

  if (pwdStr) {
    block += `${ESC_POS.DOUBLE_SIZE_BOLD}SENHA: ${pwdStr}${ESC_POS.NORMAL}\n`;
  }

  if (tableStr) {
    block += `${ESC_POS.DOUBLE_SIZE_BOLD}MESA: ${tableStr}${ESC_POS.NORMAL}\n`;
  }

  if (!pwdStr && !tableStr) {
    block += `${ESC_POS.DOUBLE_SIZE_BOLD}${typeStr}${ESC_POS.NORMAL}\n`;
  }

  block += `--------------------------------\n`;
  block += `################################\n`;
  block += `################################\n`;
  block += `${ESC_POS.ALIGN_LEFT}`;
  return block;
}

/**
 * Formatação do relatório de Fechamento de Caixa
 */
export function formatCashierReportText(order: any): string {
  let text = `================================\n`;
  text += `      FECHAMENTO DE CAIXA\n`;
  text += `    PDV ALAMBARI DEFUMADOS\n`;
  text += `================================\n`;
  text += `Data: ${new Date().toLocaleString('pt-BR')}\n`;
  text += `--------------------------------\n`;
  text += `Saldo Inicial:     R$ ${(order.initialBalance || 0).toFixed(2).replace('.', ',')}\n`;
  text += `--------------------------------\n`;
  text += `Dinheiro:          R$ ${(order.dinheiro || 0).toFixed(2).replace('.', ',')}\n`;
  text += `Cartao:            R$ ${(order.cartao || 0).toFixed(2).replace('.', ',')}\n`;
  text += `PIX:               R$ ${(order.pix || 0).toFixed(2).replace('.', ',')}\n`;
  text += `Fiado:             R$ ${(order.fiado || 0).toFixed(2).replace('.', ',')}\n`;
  text += `Outros:            R$ ${(order.outros || 0).toFixed(2).replace('.', ',')}\n`;
  text += `--------------------------------\n`;
  text += `Total de Vendas:   R$ ${(order.totalSales || 0).toFixed(2).replace('.', ',')}\n`;
  text += `Saldo Final Caixa: R$ ${(order.finalBalance || 0).toFixed(2).replace('.', ',')}\n`;
  text += `--------------------------------\n\n`;
  text += `     _________________________  \n`;
  text += `      Assinatura do Operador    \n`;
  text += `================================\n`;
  text += `  --- DESTAQUE AQUI (CORTE) --- \n`;
  text += `================================\n`;
  return text;
}

/**
 * Formata a VIA DO CLIENTE com cabeçalho oficial, destaque da senha, itens, subtotais e pagamento
 */
export function formatCustomerReceiptText(order: any): string {
  let text = `================================\n`;
  text += `         VIA DO CLIENTE\n`;
  text += `     PDV ALAMBARI DEFUMADOS\n`;
  text += `================================\n`;

  const date = order.closedAt || order.createdAt || new Date().toISOString();
  const dateStr = new Date(date).toLocaleString('pt-BR');
  text += `Data: ${dateStr}\n`;

  // DESTAQUE DA SENHA / MESA
  if (order.password || order.tableNumber) {
    text += formatCustomerSenhaHighlight(order.password, order.tableNumber);
  }

  const isRetirada = order.deliveryType === 'retirada' || order.isRetirada;
  if (order.type) {
    const tipoLabel = isRetirada ? 'RETIRADA NO BALCAO' : order.type === 'delivery' ? 'ENTREGA / DELIVERY' : order.type === 'mesa' ? 'MESA' : 'BALCAO';
    text += `TIPO: ${tipoLabel}\n`;
  }
  if (order.customerName) {
    text += `CLIENTE: ${order.customerName}\n`;
  }
  if (order.deliveryPhone) {
    text += `FONE: ${order.deliveryPhone}\n`;
  }
  if (isRetirada) {
    text += `LOCAL: RETIRADA NA LOJA / BALCAO\n`;
    if (order.deliveryAddress && order.deliveryAddress !== 'Retirada no Balcão' && order.deliveryAddress !== 'Retirada no Balcão (Buscar na Loja)') {
      text += `OBS RETIRADA: ${order.deliveryAddress}\n`;
    }
  } else {
    if (order.deliveryAddress) {
      text += `END: ${order.deliveryAddress}\n`;
    }
    if (order.deliveryRegion) {
      text += `REGIAO: ${order.deliveryRegion}\n`;
    }
  }

  text += `--------------------------------\n`;
  text += `QTD ITEM                  PRECO\n`;
  text += `--------------------------------\n`;

  for (const item of (order.items || [])) {
    const isKg = item.unit === 'kg' || (item.name && item.name.toLowerCase().includes('/kg'));
    const qtyNum = Number(item.quantity) || 1;
    const qtdLabel = isKg ? `${qtyNum.toFixed(3).replace('.', ',')}kg` : `${qtyNum}x`;
    const qtdStr = qtdLabel.padEnd(7);
    const nameStr = (item.name || '').substring(0, 15).padEnd(15);
    const itemTotal = Number(item.price || 0) * qtyNum;
    const priceStr = `R$ ${itemTotal.toFixed(2).replace('.', ',')}`.padStart(10);
    text += `${qtdStr}${nameStr}${priceStr}\n`;
    if (item.observation) {
      text += `  * Obs: ${item.observation}\n`;
    }
  }

  text += `--------------------------------\n`;

  let subtotal = order.total || 0;
  if (order.discount && order.discount > 0) {
    subtotal = (order.total || 0) + order.discount;
    if (!isRetirada && order.type === 'delivery' && order.deliveryFee) subtotal -= order.deliveryFee;
    text += `SUBTOTAL:            R$ ${subtotal.toFixed(2).replace('.', ',')}\n`;
    if (isRetirada) {
      text += `TAXA:                GRATIS (RETIRADA)\n`;
    } else if (order.type === 'delivery' && order.deliveryFee) {
      text += `TAXA ENTREGA:        R$ ${Number(order.deliveryFee).toFixed(2).replace('.', ',')}\n`;
    }
    text += `DESCONTO:           -R$ ${Number(order.discount).toFixed(2).replace('.', ',')}\n`;
  } else if (isRetirada) {
    text += `TAXA:                GRATIS (RETIRADA)\n`;
  } else if (order.type === 'delivery' && order.deliveryFee) {
    text += `TAXA ENTREGA:        R$ ${Number(order.deliveryFee).toFixed(2).replace('.', ',')}\n`;
  }

  if (order.serviceFee && order.serviceFee > 0) {
    text += `TAXA DE SERVICO:     R$ ${Number(order.serviceFee).toFixed(2).replace('.', ',')}\n`;
  }

  text += `TOTAL:               R$ ${Number(order.total || 0).toFixed(2).replace('.', ',')}\n`;

  if (order.splitPayments && order.splitPayments.length > 0) {
    const spText = order.splitPayments
      .map((sp: any) => `${(sp.method || '').toUpperCase()} (R$ ${Number(sp.amount || 0).toFixed(2).replace('.', ',')})`)
      .join(' + ');
    text += `PAGAMENTO: ${spText}\n`;
  } else {
    text += `PAGAMENTO: ${order.paymentMethod ? order.paymentMethod.toUpperCase() : 'N/A'}\n`;
  }

  text += `--------------------------------\n`;
  if (order.observations) {
    text += `OBS GERAL: ${order.observations}\n`;
    text += `--------------------------------\n`;
  }

  if (order.password) {
    const pwdFormatted = formatPasswordDisplay(order.password);
    text += `   Acompanhe o painel com sua   \n`;
    text += `            SENHA ${pwdFormatted}         \n`;
    text += `--------------------------------\n`;
  }

  text += `    Obrigado pela preferencia!  \n`;
  text += `================================\n`;
  text += `  --- DESTAQUE AQUI (CORTE) --- \n`;
  text += `================================\n`;

  return text;
}

/**
 * Formata a VIA DA PRODUÇÃO (COZINHA/CHURRASQUEIRA) com senha grande destacada, itens e observações
 */
export function formatProductionReceiptText(order: any): string {
  let text = `================================\n`;
  text += `   VIA DA PRODUCAO (COZINHA)    \n`;
  text += `     PDV ALAMBARI DEFUMADOS     \n`;
  text += `================================\n`;

  const date = order.closedAt || order.createdAt || new Date().toISOString();
  const dateStr = new Date(date).toLocaleString('pt-BR');
  text += `DATA: ${dateStr}\n`;
  text += `================================\n`;

  const isRetirada = order.deliveryType === 'retirada' || order.isRetirada;
  // DESTAQUE MAXIMO DA SENHA / MESA NA PRODUCAO
  text += formatProductionSenhaHighlight(order.password, order.tableNumber, order.type, isRetirada);

  if (order.type) {
    const tipoLabel = isRetirada ? 'RETIRADA NO BALCAO' : order.type === 'delivery' ? 'ENTREGA / DELIVERY' : order.type === 'mesa' ? 'MESA' : 'BALCAO';
    text += `TIPO: ${tipoLabel}\n`;
  }
  if (order.customerName) {
    text += `CLIENTE: ${order.customerName}\n`;
  }
  if (isRetirada) {
    text += `LOCAL: RETIRADA NO BALCAO (CLIENTE BUSCA)\n`;
    if (order.deliveryAddress && order.deliveryAddress !== 'Retirada no Balcão' && order.deliveryAddress !== 'Retirada no Balcão (Buscar na Loja)') {
      text += `OBS: ${order.deliveryAddress}\n`;
    }
  } else {
    if (order.deliveryAddress) {
      text += `END: ${order.deliveryAddress}\n`;
    }
    if (order.deliveryRegion) {
      text += `REGIAO: ${order.deliveryRegion}\n`;
    }
  }

  text += `--------------------------------\n`;
  text += `ITENS PARA PREPARO:\n`;
  text += `--------------------------------\n`;

  for (const item of (order.items || [])) {
    const isKg = item.unit === 'kg' || (item.name && item.name.toLowerCase().includes('/kg'));
    const qtyLabel = isKg
      ? `${Number(item.quantity || 0).toFixed(3).replace('.', ',')}kg`
      : `${item.quantity}x`;
    text += `${qtyLabel} ${item.name}\n`;
    if (item.observation) {
      text += `  *** OBS: ${item.observation}\n`;
    }
  }

  text += `--------------------------------\n`;

  if (order.observations) {
    text += `********************************\n`;
    text += `ATENCAO OBS GERAL:\n`;
    text += `${order.observations}\n`;
    text += `********************************\n`;
  }

  text += `   ALAMBARI CONTROLE PRODUCAO   \n`;
  text += `================================\n`;
  text += `  --- DESTAQUE AQUI (CORTE) --- \n`;
  text += `================================\n`;

  return text;
}

/**
 * Formata a CONFERÊNCIA DE CONTA (PRÉ-CONTA) DA MESA para conferência do cliente antes do fechamento
 */
export function formatTablePreBillText(order: any): string {
  let text = `================================\n`;
  text += `${ESC_POS.BOLD_ON}`;
  text += `      CONFERENCIA DE CONTA      \n`;
  text += `          (PRE-CONTA)           \n`;
  text += `     PDV ALAMBARI DEFUMADOS     \n`;
  text += `================================\n`;
  text += `* NAO E DOCUMENTO FISCAL *\n`;

  const date = order.createdAt || new Date().toISOString();
  const dateStr = new Date(date).toLocaleString('pt-BR');
  text += `Data/Hora: ${dateStr}\n`;
  text += `${ESC_POS.BOLD_OFF}`;

  // DESTAQUE DA MESA EM TAMANHO GRANDE
  text += `${ESC_POS.ALIGN_CENTER}`;
  text += `================================\n`;
  text += `${ESC_POS.DOUBLE_SIZE_BOLD}MESA ${order.tableNumber}${ESC_POS.NORMAL}\n`;
  text += `================================\n`;
  text += `${ESC_POS.ALIGN_LEFT}`;

  text += `${ESC_POS.BOLD_ON}`;
  if (order.customerName) {
    text += `CLIENTE: ${order.customerName}\n`;
  }
  if (order.customerPhone) {
    text += `FONE: ${order.customerPhone}\n`;
  }

  text += `--------------------------------\n`;
  text += `QTD ITEM                  VALOR \n`;
  text += `--------------------------------\n`;

  for (const item of (order.items || [])) {
    const isKg = item.unit === 'kg' || (item.name && item.name.toLowerCase().includes('/kg'));
    const qtyNum = Number(item.quantity) || 1;
    const priceNum = Number(item.price) || 0;
    const itemTotal = priceNum * qtyNum;

    const qtyStr = isKg ? `${qtyNum.toFixed(3).replace('.', ',')}kg` : `${qtyNum}x`;
    const qtdFormatted = qtyStr.padEnd(7);
    const nameStr = (item.name || '').substring(0, 15).padEnd(15);
    const priceStr = `R$ ${itemTotal.toFixed(2).replace('.', ',')}`.padStart(10);
    text += `${qtdFormatted}${nameStr}${priceStr}\n`;
    if (isKg) {
      text += `  (R$ ${priceNum.toFixed(2).replace('.', ',')}/kg)\n`;
    }
    if (item.observation) {
      text += `  ** Obs: ${item.observation}\n`;
    }
  }

  text += `--------------------------------\n`;

  let subtotal = Number(order.total || 0);
  if (order.discount && Number(order.discount) > 0) {
    subtotal += Number(order.discount);
    text += `SUBTOTAL:            R$ ${subtotal.toFixed(2).replace('.', ',')}\n`;
    text += `DESCONTO:           -R$ ${Number(order.discount).toFixed(2).replace('.', ',')}\n`;
  }
  text += `${ESC_POS.BOLD_OFF}`;

  // TOTAL EM DESTAQUE MÁXIMO (TAMANHO DUPLO E NEGRITO)
  text += `================================\n`;
  text += `${ESC_POS.ALIGN_CENTER}`;
  text += `${ESC_POS.DOUBLE_SIZE_BOLD}TOTAL: R$ ${Number(order.total || 0).toFixed(2).replace('.', ',')}${ESC_POS.NORMAL}\n`;
  text += `${ESC_POS.ALIGN_LEFT}`;
  text += `================================\n`;

  text += `${ESC_POS.BOLD_ON}`;
  text += `STATUS: CONTA ABERTA (CONFERIR)\n`;
  text += `Aguardando pagamento no caixa\n`;
  text += `--------------------------------\n`;
  text += `   Formas de pagamento aceitas: \n`;
  text += `     Dinheiro, Cartao e PIX     \n`;
  text += `--------------------------------\n`;
  if (order.observations) {
    text += `OBS: ${order.observations}\n`;
    text += `--------------------------------\n`;
  }
  text += `   Favor conferir seu consumo!  \n`;
  text += `    Obrigado pela preferencia!  \n`;
  text += `${ESC_POS.BOLD_OFF}`;
  text += `================================\n`;
  text += `  --- DESTAQUE AQUI (CORTE) --- \n`;
  text += `================================\n`;

  return text;
}

/**
 * Função mantida para retrocompatibilidade geral.
 * Se nenhuma opção for passada, gera ambas as vias com indicação clara.
 */
export function formatOrderToText(order: any, options?: { customerOnly?: boolean; productionOnly?: boolean }): string {
  if (order.isCashierReport) {
    return formatCashierReportText(order);
  }

  if (order.isPreBill || order.isPreConta) {
    return formatTablePreBillText(order);
  }

  if (options?.customerOnly) {
    return formatCustomerReceiptText(order);
  }

  if (options?.productionOnly) {
    return formatProductionReceiptText(order);
  }

  // Gera ambas as vias
  return formatCustomerReceiptText(order) + '\n\n' + formatProductionReceiptText(order);
}
