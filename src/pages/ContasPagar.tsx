import React, { useState, useEffect, useMemo } from 'react';
import { collection, addDoc, onSnapshot, deleteDoc, doc, updateDoc, deleteField } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  Plus, 
  Edit, 
  Trash2, 
  X, 
  AlertCircle, 
  Calendar, 
  DollarSign, 
  Search, 
  Check, 
  RotateCcw,
  Tag,
  AlertTriangle,
  Receipt,
  Clock,
  FileText,
  Layers,
  CreditCard,
  Split,
  ChevronDown,
  ChevronUp,
  ShoppingBag
} from 'lucide-react';
import { format, isBefore, startOfDay, parseISO, addMonths, addDays } from 'date-fns';

interface Bill {
  id: string;
  description: string;
  amount: number;
  dueDate: string; // ISO String or date YYYY-MM-DD
  status: 'pending' | 'paid';
  createdAt: string;
  paymentDate?: string;
  category?: string;
  notes?: string;
  // Installment (compra/conta parcelada)
  isInstallment?: boolean;
  installmentNumber?: number;
  totalInstallments?: number;
  installmentGroupId?: string;
  totalPurchaseAmount?: number;
}

const DEFAULT_CATEGORIES = [
  'Matéria-prima',
  'Embalagens',
  'Energia / Água',
  'Internet / Telefone',
  'Aluguel',
  'Impostos / Taxas',
  'Salários',
  'Manutenção',
  'Marketing / Divulgação',
  'Outros'
];

export default function ContasPagar() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid' | 'overdue' | 'installment'>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  
  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [billToDelete, setBillToDelete] = useState<Bill | null>(null);
  
  // Form states
  const [formData, setFormData] = useState({
    description: '',
    amount: '',
    dueDate: format(new Date(), 'yyyy-MM-dd'),
    category: 'Matéria-prima',
    notes: '',
    customCategory: '',
    isCustomCategory: false,
    // Installment fields
    isInstallment: false,
    totalInstallments: 3,
    installmentInterval: 'mensal' as 'mensal' | 'quinzenal' | 'semanal' | 'dias',
    customIntervalDays: 30,
    valueCalculationMode: 'total' as 'total' | 'parcela',
  });

  // Fetch bills from Firestore
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'bills'),
      (snapshot) => {
        const list: Bill[] = [];
        snapshot.forEach((doc) => {
          const data = doc.data() as any;
          const rawAmount = data.amount;
          const parsedAmount = typeof rawAmount === 'number'
            ? rawAmount
            : parseFloat(String(rawAmount || '0').replace(',', '.'));
          
          list.push({
            id: doc.id,
            description: data.description || 'Sem descrição',
            amount: isNaN(parsedAmount) ? 0 : parsedAmount,
            dueDate: data.dueDate || new Date().toISOString(),
            status: data.status === 'paid' ? 'paid' : 'pending',
            createdAt: data.createdAt || new Date().toISOString(),
            category: data.category || 'Outros',
            notes: data.notes || '',
            paymentDate: data.paymentDate || undefined,
            isInstallment: Boolean(data.isInstallment),
            installmentNumber: data.installmentNumber ? Number(data.installmentNumber) : undefined,
            totalInstallments: data.totalInstallments ? Number(data.totalInstallments) : undefined,
            installmentGroupId: data.installmentGroupId || undefined,
            totalPurchaseAmount: data.totalPurchaseAmount ? Number(data.totalPurchaseAmount) : undefined
          });
        });
        
        // Sort by dueDate ascending, then createdAt descending
        list.sort((a, b) => {
          const tA = a.dueDate ? new Date(a.dueDate).getTime() : 0;
          const tB = b.dueDate ? new Date(b.dueDate).getTime() : 0;
          const dateDiff = (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
          if (dateDiff !== 0) return dateDiff;
          
          const cA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const cB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return (isNaN(cB) ? 0 : cB) - (isNaN(cA) ? 0 : cA);
        });
        
        setBills(list);
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'bills')
    );
    return () => unsubscribe();
  }, []);

  // Set the categories options gathered from current bills + defaults
  const categoriesList = useMemo(() => {
    const dynamicCats = bills
      .map((b) => b.category)
      .filter((cat): cat is string => !!cat && !DEFAULT_CATEGORIES.includes(cat));
    return [...DEFAULT_CATEGORIES, ...Array.from(new Set(dynamicCats))];
  }, [bills]);

  // Dynamic calculations for installment schedule
  const computedInstallments = useMemo(() => {
    if (!formData.isInstallment) return [];
    const count = Math.max(2, Math.min(48, Number(formData.totalInstallments) || 2));
    const rawVal = parseFloat(formData.amount.replace(',', '.'));
    const amountVal = isNaN(rawVal) || rawVal < 0 ? 0 : rawVal;

    let baseDate: Date;
    try {
      baseDate = formData.dueDate ? new Date(formData.dueDate + 'T12:00:00') : new Date();
      if (isNaN(baseDate.getTime())) baseDate = new Date();
    } catch {
      baseDate = new Date();
    }

    let eachAmount = 0;
    let totalSum = 0;
    if (formData.valueCalculationMode === 'total') {
      totalSum = amountVal;
      eachAmount = Math.floor((totalSum / count) * 100) / 100;
    } else {
      eachAmount = amountVal;
      totalSum = Math.round(eachAmount * count * 100) / 100;
    }

    const items: { number: number; dueDate: string; amount: number }[] = [];
    let accumulated = 0;

    for (let i = 1; i <= count; i++) {
      let instDate: Date;
      if (formData.installmentInterval === 'mensal') {
        instDate = addMonths(baseDate, i - 1);
      } else if (formData.installmentInterval === 'quinzenal') {
        instDate = addDays(baseDate, (i - 1) * 15);
      } else if (formData.installmentInterval === 'semanal') {
        instDate = addDays(baseDate, (i - 1) * 7);
      } else {
        const step = Math.max(1, Number(formData.customIntervalDays) || 30);
        instDate = addDays(baseDate, (i - 1) * step);
      }

      let itemAmt = eachAmount;
      if (formData.valueCalculationMode === 'total') {
        if (i === count) {
          // Adjust cents difference on last installment
          itemAmt = Math.round((totalSum - accumulated) * 100) / 100;
        } else {
          accumulated += itemAmt;
        }
      }

      items.push({
        number: i,
        dueDate: format(instDate, 'yyyy-MM-dd'),
        amount: Math.max(0, itemAmt)
      });
    }

    return items;
  }, [
    formData.isInstallment,
    formData.totalInstallments,
    formData.amount,
    formData.dueDate,
    formData.installmentInterval,
    formData.customIntervalDays,
    formData.valueCalculationMode
  ]);

  // Open modal for editing
  const handleEditClick = (bill: Bill) => {
    setEditingBill(bill);
    const isCustom = !DEFAULT_CATEGORIES.includes(bill.category || '');
    const datePart = bill.dueDate ? bill.dueDate.split('T')[0] : format(new Date(), 'yyyy-MM-dd');
    setFormData({
      description: bill.description,
      amount: bill.amount.toString(),
      dueDate: datePart,
      category: isCustom ? 'custom' : (bill.category || 'Matéria-prima'),
      notes: bill.notes || '',
      customCategory: isCustom ? (bill.category || '') : '',
      isCustomCategory: isCustom,
      isInstallment: Boolean(bill.isInstallment),
      totalInstallments: bill.totalInstallments || 3,
      installmentInterval: 'mensal',
      customIntervalDays: 30,
      valueCalculationMode: 'total',
    });
    setIsModalOpen(true);
  };

  // Open modal for new bill
  const handleNewClick = () => {
    setEditingBill(null);
    setFormData({
      description: '',
      amount: '',
      dueDate: format(new Date(), 'yyyy-MM-dd'),
      category: 'Matéria-prima',
      notes: '',
      customCategory: '',
      isCustomCategory: false,
      isInstallment: false,
      totalInstallments: 3,
      installmentInterval: 'mensal',
      customIntervalDays: 30,
      valueCalculationMode: 'total',
    });
    setIsModalOpen(true);
  };

  // Toggle paid status instantly
  const handleToggleStatus = async (bill: Bill) => {
    try {
      const isPaid = bill.status === 'paid';
      const updatedData: any = {
        status: isPaid ? 'pending' : 'paid',
        paymentDate: isPaid ? deleteField() : new Date().toISOString(),
        description: bill.description || 'Sem descrição',
        amount: typeof bill.amount === 'number' ? bill.amount : parseFloat(String(bill.amount || '0')) || 0,
        createdAt: bill.createdAt ? bill.createdAt : new Date().toISOString(),
        category: bill.category || 'Outros',
        notes: bill.notes || '',
        isInstallment: Boolean(bill.isInstallment)
      };

      if (bill.installmentNumber) updatedData.installmentNumber = bill.installmentNumber;
      if (bill.totalInstallments) updatedData.totalInstallments = bill.totalInstallments;
      if (bill.installmentGroupId) updatedData.installmentGroupId = bill.installmentGroupId;
      if (bill.totalPurchaseAmount) updatedData.totalPurchaseAmount = bill.totalPurchaseAmount;
      
      const dStr = bill.dueDate || new Date().toISOString();
      updatedData.dueDate = dStr.includes('T') ? dStr : new Date(dStr + 'T12:00:00').toISOString();

      await updateDoc(doc(db, 'bills', bill.id), updatedData);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `bills/${bill.id}`);
    }
  };

  // Delete single bill
  const handleDeleteBill = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'bills', id));
      setBillToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `bills/${id}`);
    }
  };

  // Delete all installments from a group
  const handleDeleteAllInstallments = async (groupId: string) => {
    try {
      const toDelete = bills.filter(b => b.installmentGroupId === groupId);
      await Promise.all(toDelete.map(b => deleteDoc(doc(db, 'bills', b.id))));
      setBillToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `bills/group/${groupId}`);
    }
  };

  // Submit form (create single bill OR generate installment schedule)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const amountParsed = parseFloat(formData.amount.replace(',', '.'));
      if (isNaN(amountParsed) || amountParsed <= 0) {
        alert('Por favor, informe um valor maior que zero.');
        return;
      }

      if (!formData.description.trim()) {
        alert('Por favor, informe a descrição da conta.');
        return;
      }

      const finalCategory = formData.isCustomCategory 
        ? formData.customCategory.trim() 
        : formData.category;

      if (!finalCategory) {
        alert('Por favor, informe ou selecione uma categoria.');
        return;
      }

      // Format Due Date to start of day in ISO
      const due = new Date(formData.dueDate + 'T12:00:00');
      const dueISO = due.toISOString();

      let finalCreatedAt = new Date().toISOString();
      if (editingBill && editingBill.createdAt) {
        try {
          const rawCreated = editingBill.createdAt;
          const parsed = new Date(rawCreated.includes('T') ? rawCreated : rawCreated.replace(' ', 'T'));
          if (!isNaN(parsed.getTime())) {
            finalCreatedAt = parsed.toISOString();
          } else {
            finalCreatedAt = rawCreated;
          }
        } catch {
          finalCreatedAt = editingBill.createdAt;
        }
      }

      if (editingBill) {
        // Editing an existing bill
        const payData: any = {
          description: formData.description.trim(),
          amount: amountParsed,
          dueDate: dueISO,
          category: finalCategory,
          notes: formData.notes.trim(),
          status: editingBill.status || 'pending',
          createdAt: finalCreatedAt
        };

        if (editingBill.paymentDate) {
          payData.paymentDate = editingBill.paymentDate;
        }
        if (editingBill.isInstallment) {
          payData.isInstallment = true;
          if (editingBill.installmentNumber) payData.installmentNumber = editingBill.installmentNumber;
          if (editingBill.totalInstallments) payData.totalInstallments = editingBill.totalInstallments;
          if (editingBill.installmentGroupId) payData.installmentGroupId = editingBill.installmentGroupId;
          if (editingBill.totalPurchaseAmount) payData.totalPurchaseAmount = editingBill.totalPurchaseAmount;
        }

        await updateDoc(doc(db, 'bills', editingBill.id), payData);
      } else if (formData.isInstallment) {
        // Creating a new installment purchase with N installments
        const count = Math.max(2, Math.min(48, Number(formData.totalInstallments) || 2));
        const installmentGroupId = 'inst_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const totalPurchaseAmount = computedInstallments.reduce((sum, item) => sum + item.amount, 0);

        for (const item of computedInstallments) {
          const installmentDueISO = new Date(item.dueDate + 'T12:00:00').toISOString();
          const cleanDesc = formData.description.trim();
          const instNotes = `${formData.notes.trim() ? formData.notes.trim() + '\n' : ''}Compra Parcelada (${item.number}/${count}) • Total da compra: R$ ${totalPurchaseAmount.toFixed(2).replace('.', ',')}`;

          const payData: any = {
            description: `${cleanDesc} (${item.number}/${count})`,
            amount: item.amount,
            dueDate: installmentDueISO,
            category: finalCategory,
            notes: instNotes,
            status: 'pending',
            createdAt: new Date().toISOString(),
            isInstallment: true,
            installmentNumber: item.number,
            totalInstallments: count,
            installmentGroupId,
            totalPurchaseAmount
          };

          await addDoc(collection(db, 'bills'), payData);
        }
      } else {
        // Creating a single standard bill
        const payData: Omit<Bill, 'id'> = {
          description: formData.description.trim(),
          amount: amountParsed,
          dueDate: dueISO,
          category: finalCategory,
          notes: formData.notes.trim(),
          status: 'pending',
          createdAt: finalCreatedAt,
          isInstallment: false
        };

        await addDoc(collection(db, 'bills'), payData);
      }

      setIsModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error, 
        editingBill ? OperationType.UPDATE : OperationType.CREATE, 
        editingBill ? `bills/${editingBill.id}` : 'bills'
      );
    }
  };

  // Filter logic helper to check if a pending bill is overdue
  const isOverdue = (bill: Bill) => {
    if (bill.status === 'paid' || !bill.dueDate) return false;
    try {
      const today = startOfDay(new Date());
      const datePart = bill.dueDate.split('T')[0];
      const due = startOfDay(new Date(datePart + 'T12:00:00'));
      return isBefore(due, today);
    } catch {
      return false;
    }
  };

  // Filter bills
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      // 1. Search filter
      const matchesSearch = b.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (b.category && b.category.toLowerCase().includes(searchTerm.toLowerCase()));
      
      // 2. Category filter
      const matchesCategory = selectedCategory === 'all' || b.category === selectedCategory;

      // 3. Status filter
      let matchesStatus = true;
      if (statusFilter === 'pending') {
        matchesStatus = b.status === 'pending';
      } else if (statusFilter === 'paid') {
        matchesStatus = b.status === 'paid';
      } else if (statusFilter === 'overdue') {
        matchesStatus = isOverdue(b);
      } else if (statusFilter === 'installment') {
        matchesStatus = !!b.isInstallment;
      }

      // 4. Period filter
      let matchesPeriod = true;
      if (b.dueDate) {
        const datePart = b.dueDate.split('T')[0];
        if (startDate && datePart < startDate) {
          matchesPeriod = false;
        }
        if (endDate && datePart > endDate) {
          matchesPeriod = false;
        }
      } else if (startDate || endDate) {
        matchesPeriod = false;
      }

      return matchesSearch && matchesCategory && matchesStatus && matchesPeriod;
    });
  }, [bills, searchTerm, selectedCategory, statusFilter, startDate, endDate]);

  // Calculations for Kpis
  const kpis = useMemo(() => {
    let pendingSum = 0;
    let overdueSum = 0;
    let paidSum = 0;
    let overdueCount = 0;
    let installmentCount = 0;
    let installmentSum = 0;

    bills.forEach((b) => {
      if (b.isInstallment) {
        installmentCount++;
        installmentSum += b.amount;
      }
      if (b.status === 'paid') {
        paidSum += b.amount;
      } else {
        pendingSum += b.amount;
        if (isOverdue(b)) {
          overdueSum += b.amount;
          overdueCount++;
        }
      }
    });

    return {
      pendingSum,
      overdueSum,
      paidSum,
      overdueCount,
      installmentCount,
      installmentSum,
      totalCount: bills.length
    };
  }, [bills]);

  const exportToPDF = () => {
    try {
      const doc = new jsPDF();

      // Configure PDF document properties
      doc.setProperties({
        title: 'Relatório de Contas a Pagar - Alambari Defumados',
        subject: 'Contas a Pagar',
        author: 'Alambari Defumados',
        creator: 'Alambari Defumados System'
      });

      // Banner/Header Background
      doc.setFillColor(31, 41, 55); // Dark Charcoal/Slate
      doc.rect(0, 0, 210, 40, 'F');

      // Title
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(22);
      doc.text('ALAMBARI DEFUMADOS', 14, 18);

      // Subtitle
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(229, 231, 235);
      doc.text('Relatório de Contas a Pagar - Controle de Despesas', 14, 26);
      
      // Date of generation
      const todayFormatted = format(new Date(), 'dd/MM/yyyy HH:mm:ss');
      doc.setFontSize(9);
      doc.setTextColor(156, 163, 175);
      doc.text(`Gerado em: ${todayFormatted}`, 145, 26);

      // Section: Filter Details
      doc.setTextColor(31, 41, 55);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('Parâmetros do Relatório', 14, 52);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(75, 85, 99);

      const periodText = (startDate || endDate)
        ? `${startDate ? format(new Date(startDate + 'T12:00:00'), 'dd/MM/yyyy') : 'Qualquer data'} até ${endDate ? format(new Date(endDate + 'T12:00:00'), 'dd/MM/yyyy') : 'Qualquer data'}`
        : 'Todos os períodos';
      
      const categoryText = selectedCategory === 'all' ? 'Todas as Categorias' : selectedCategory;
      
      const statusTextMap: Record<string, string> = {
        all: 'Todos',
        pending: 'Pendentes',
        paid: 'Pagas',
        overdue: 'Atrasadas',
        installment: 'Parceladas'
      };
      const statusText = statusTextMap[statusFilter] || 'Todos';

      doc.text(`Período de Vencimento: ${periodText}`, 14, 60);
      doc.text(`Categoria Selecionada: ${categoryText}`, 14, 66);
      doc.text(`Filtro de Status: ${statusText}`, 14, 72);

      // Quick Key Metrics/KPIs calculated on the filtered bills list
      let filteredPaidSum = 0;
      let filteredPendingSum = 0;
      let filteredOverdueSum = 0;

      filteredBills.forEach((b) => {
        if (b.status === 'paid') {
          filteredPaidSum += b.amount;
        } else {
          filteredPendingSum += b.amount;
          if (isOverdue(b)) {
            filteredOverdueSum += b.amount;
          }
        }
      });
      const filteredTotal = filteredPaidSum + filteredPendingSum;

      // Section: Summary Metrics Card Block
      doc.setFillColor(249, 250, 251); // Gray-50
      doc.rect(14, 78, 182, 30, 'F');
      doc.setDrawColor(229, 231, 235);
      doc.rect(14, 78, 182, 30, 'D');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text('TOTAL PAGO', 20, 86);
      doc.text('PENDENTE A PAGAR', 65, 86);
      doc.text('DO PENDENTE: EM ATRASO', 115, 86);
      doc.text('TOTAL RELATÓRIO', 162, 86);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(16, 185, 129); // Emerald-500
      doc.text(`R$ ${filteredPaidSum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 20, 96);

      doc.setTextColor(245, 158, 11); // Amber-500
      doc.text(`R$ ${filteredPendingSum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 65, 96);

      doc.setTextColor(239, 68, 68); // Red-500
      doc.text(`R$ ${filteredOverdueSum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 115, 96);

      doc.setTextColor(31, 41, 55); // Gray-800
      doc.text(`R$ ${filteredTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 162, 96);

      // Section: Title for Table of Accounts
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(31, 41, 55);
      doc.text(`Detalhe das Contas Filtradas (${filteredBills.length} itens)`, 14, 118);

      // Prepare Table Data
      const tableColumn = ['Vencimento', 'Descrição / Credor', 'Categoria', 'Status', 'Valor (R$)'];
      const tableRows = filteredBills.map((bill) => {
        let billDateStr = '';
        try {
          if (bill.dueDate) {
            const datePart = bill.dueDate.split('T')[0];
            const parts = datePart.split('-');
            if (parts.length === 3) {
              billDateStr = `${parts[2]}/${parts[1]}/${parts[0]}`;
            } else {
              billDateStr = format(parseISO(bill.dueDate), 'dd/MM/yyyy');
            }
          }
        } catch {
          billDateStr = 'Data inválida';
        }

        let statusStr = 'Pendente';
        if (bill.status === 'paid') {
          statusStr = 'Pago';
        } else if (isOverdue(bill)) {
          statusStr = 'Atrasado';
        }

        return [
          billDateStr,
          bill.description + (bill.notes ? `\nObs: ${bill.notes}` : ''),
          bill.category || 'Geral',
          statusStr,
          bill.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        ];
      });

      // Generate Table using AutoTable
      autoTable(doc, {
        head: [tableColumn],
        body: tableRows,
        startY: 124,
        theme: 'striped',
        headStyles: {
          fillColor: [185, 28, 28], // Red-700
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 9,
          halign: 'left'
        },
        columnStyles: {
          0: { cellWidth: 26 }, // Date
          1: { cellWidth: 'auto' }, // Desc
          2: { cellWidth: 35 }, // Cat
          3: { cellWidth: 22, halign: 'center' }, // Status
          4: { cellWidth: 28, halign: 'right' } // Amount
        },
        bodyStyles: {
          fontSize: 8,
          textColor: [55, 65, 81]
        },
        alternateRowStyles: {
          fillColor: [249, 250, 251]
        },
        didParseCell: (data) => {
          // Highlight Atrasado rows in Red/Orange colors
          if (data.column.index === 3) {
            const cellValue = data.cell.text[0];
            if (cellValue === 'Atrasado') {
              data.cell.styles.textColor = [220, 38, 38]; // Red-600
              data.cell.styles.fontStyle = 'bold';
            } else if (cellValue === 'Pago') {
              data.cell.styles.textColor = [16, 185, 129]; // Emerald-500
              data.cell.styles.fontStyle = 'bold';
            } else {
              data.cell.styles.textColor = [245, 158, 11]; // Amber-500
              data.cell.styles.fontStyle = 'bold';
            }
          }
        },
        didDrawPage: (data) => {
          // Footer
          const pageCount = doc.getNumberOfPages();
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(156, 163, 175);
          doc.text(`Página ${data.pageNumber} de ${pageCount}`, 14, 285);
          doc.text('Alambari Defumados © - Sistema de Controle Integrado', 140, 285);
        }
      });

      // Show save dialog
      const fileDate = format(new Date(), 'yyyy-MM-dd_HH-mm');
      doc.save(`relatorio_contas_pagar_${fileDate}.pdf`);

    } catch (err) {
      console.error('Erro ao gerar relatório PDF:', err);
      alert('Ocorreu um erro ao exportar o relatório PDF.');
    }
  };

  return (
    <div className="flex flex-col space-y-6">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-800 flex items-center gap-2">
            <Receipt className="h-7 w-7 text-red-500" /> Contas a Pagar
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Controle de despesas, fornecedores e obrigações do Alambari Defumados.
          </p>
        </div>
        <button
          onClick={handleNewClick}
          className="bg-red-600 text-white font-bold py-2.5 px-4 rounded-xl shadow-lg hover:bg-red-700 hover:shadow-xl transition-all flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="h-5 w-5" /> Nova Conta
        </button>
      </div>

      {/* KPI Cards section */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card: Total Pendentes */}
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex items-center space-x-4">
          <div className="p-3 bg-amber-50 rounded-lg text-amber-500 shrink-0">
            <DollarSign className="h-6 w-6" />
          </div>
          <div>
            <p className="text-gray-500 font-medium text-xs uppercase tracking-wider">A Pagar (Pendente)</p>
            <p className="text-xl font-black text-gray-800 mt-0.5">
              R$ {kpis.pendingSum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* Card: Atrasadas */}
        <div className={`rounded-xl p-4 shadow-sm border transition-all flex items-center space-x-4 ${
          kpis.overdueCount > 0 
            ? 'bg-rose-50 border-rose-100 text-rose-800' 
            : 'bg-white border-gray-100'
        }`}>
          <div className={`p-3 rounded-lg shrink-0 ${
            kpis.overdueCount > 0 ? 'bg-rose-100 text-rose-600' : 'bg-gray-100 text-gray-500'
          }`}>
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <p className="text-gray-500 font-medium text-xs uppercase tracking-wider">Contas Atrasadas</p>
            <p className={`text-xl font-black mt-0.5 ${kpis.overdueCount > 0 ? 'text-rose-600' : 'text-gray-800'}`}>
              R$ {kpis.overdueSum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-[10px] font-bold text-gray-400 mt-0.5">
              {kpis.overdueCount} {kpis.overdueCount === 1 ? 'conta com atraso' : 'contas com atraso'}
            </p>
          </div>
        </div>

        {/* Card: Total Pagas */}
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex items-center space-x-4">
          <div className="p-3 bg-emerald-50 rounded-lg text-emerald-500 shrink-0">
            <Check className="h-6 w-6" />
          </div>
          <div>
            <p className="text-gray-500 font-medium text-xs uppercase tracking-wider">Total Pago</p>
            <p className="text-xl font-black text-gray-800 mt-0.5">
              R$ {kpis.paidSum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* Card: Próximos Lançamentos */}
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex items-center space-x-4">
          <div className="p-3 bg-blue-50 rounded-lg text-blue-500 shrink-0">
            <Calendar className="h-6 w-6" />
          </div>
          <div>
            <p className="text-gray-500 font-medium text-xs uppercase tracking-wider">Total Lançado</p>
            <p className="text-xl font-black text-gray-800 mt-0.5">
              {(kpis.pendingSum + kpis.paidSum).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </p>
            <p className="text-[10px] font-bold text-gray-400 mt-0.5">
              {kpis.totalCount} {kpis.totalCount === 1 ? 'conta registrada' : 'contas registradas'}
            </p>
          </div>
        </div>
      </div>

      {/* Filters bar */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Quick filters tabs */}
        <div className="flex border-b border-gray-100 md:border-none overflow-x-auto whitespace-nowrap scrollbar-thin rounded-lg bg-gray-50 p-1 shrink-0 gap-1">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-4 py-1.5 rounded-md font-bold text-xs transition-all ${
              statusFilter === 'all' 
                ? 'bg-red-600 text-white shadow-sm' 
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
            }`}
          >
            Todas ({bills.length})
          </button>
          <button
            onClick={() => setStatusFilter('pending')}
            className={`px-4 py-1.5 rounded-md font-bold text-xs transition-all flex items-center gap-1.5 ${
              statusFilter === 'pending' 
                ? 'bg-amber-500 text-white shadow-sm' 
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
            }`}
          >
            Pendentes ({bills.filter(b => b.status === 'pending').length})
          </button>
          <button
            onClick={() => setStatusFilter('overdue')}
            className={`px-4 py-1.5 rounded-md font-bold text-xs transition-all flex items-center gap-1.5 ${
              statusFilter === 'overdue' 
                ? 'bg-rose-600 text-white shadow-sm' 
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
            }`}
          >
            Atrasadas ({kpis.overdueCount})
          </button>
          <button
            onClick={() => setStatusFilter('paid')}
            className={`px-4 py-1.5 rounded-md font-bold text-xs transition-all flex items-center gap-1.5 ${
              statusFilter === 'paid' 
                ? 'bg-emerald-600 text-white shadow-sm' 
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
            }`}
          >
            Pagas ({bills.filter(b => b.status === 'paid').length})
          </button>
          <button
            onClick={() => setStatusFilter('installment')}
            className={`px-4 py-1.5 rounded-md font-bold text-xs transition-all flex items-center gap-1.5 ${
              statusFilter === 'installment' 
                ? 'bg-purple-600 text-white shadow-sm' 
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Parceladas ({kpis.installmentCount})
          </button>
        </div>

        {/* Category & Search Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-grow md:justify-end">
          {/* Categoria */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="border border-gray-200 bg-white rounded-lg px-3 py-2 text-xs font-bold text-gray-600 outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 h-10"
          >
            <option value="all">Todas as Categorias</option>
            {categoriesList.map((cat, i) => (
              <option key={i} value={cat}>{cat}</option>
            ))}
          </select>

          {/* Search bar */}
          <div className="relative flex-grow sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Pesquisar contas..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-xs outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 w-full font-medium h-10"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')} 
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Date Range & PDF Export Control Panel */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full md:w-auto">
          <div className="flex items-center gap-2 text-gray-500 shrink-0">
            <Calendar className="h-4 w-4" />
            <span className="text-xs font-bold">Vencimento de:</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="border border-gray-200 bg-white rounded-lg px-2.5 py-1.5 text-xs font-bold text-gray-600 outline-none focus:border-red-500 h-9"
              title="Data inicial de vencimento"
            />
            <span className="text-xs text-gray-400 font-bold">até</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="border border-gray-200 bg-white rounded-lg px-2.5 py-1.5 text-xs font-bold text-gray-600 outline-none focus:border-red-500 h-9"
              title="Data final de vencimento"
            />
            {(startDate || endDate) && (
              <button
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="text-xs text-red-600 hover:text-red-700 font-bold hover:underline transition-all"
              >
                Limpar Período
              </button>
            )}
          </div>
        </div>

        {/* Action Button to Export PDF */}
        <button
          onClick={exportToPDF}
          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 px-4 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 text-xs cursor-pointer w-full md:w-auto"
        >
          <FileText className="h-4 w-4" /> Exportar Relatório PDF
        </button>
      </div>

      {/* Bills table/list */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        {filteredBills.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            <AlertCircle className="h-10 w-10 text-gray-300 mx-auto mb-3" />
            <p className="font-bold">Nenhuma conta encontrada</p>
            <p className="text-xs text-gray-400 mt-1">
              Verifique os filtros ou adicione uma nova conta de despesa.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100">
              <thead className="bg-gray-50">
                <tr>
                  <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Vencimento</th>
                  <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider font-semibold">Descrição</th>
                  <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Categoria</th>
                  <th scope="col" className="px-6 py-4 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">Valor</th>
                  <th scope="col" className="px-6 py-4 text-center text-xs font-bold text-gray-500 uppercase tracking-wider font-semibold">Status</th>
                  <th scope="col" className="px-6 py-4 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">Ações</th>
                </tr>
              </thead>
              <tbody id="bills-table-body" className="bg-white divide-y divide-gray-100">
                {filteredBills.map((bill) => {
                  const overdue = isOverdue(bill);
                  return (
                    <tr
                      key={bill.id}
                      className={`transition-all duration-300 border-l-4 ${
                        overdue 
                          ? 'bg-gradient-to-r from-red-50/90 via-rose-50/40 to-white hover:from-red-100/95 hover:via-rose-100/60 hover:to-white border-l-red-500 animate-[pulse_4s_ease-in-out_infinite]' 
                          : 'border-l-transparent hover:bg-gray-50/50'
                      }`}
                    >
                        {/* Vencimento */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center space-x-2">
                            {overdue ? (
                              <AlertTriangle className="h-4.5 w-4.5 text-red-600 animate-bounce shrink-0 filter drop-shadow-[0_2px_3px_rgba(239,68,68,0.25)]" />
                            ) : (
                              <Calendar className="h-4 w-4 text-gray-400" />
                            )}
                            <span className={`text-sm font-black ${
                              overdue 
                                ? 'text-red-700 font-extrabold' 
                                : bill.status === 'paid' ? 'text-gray-400 line-through' : 'text-gray-700'
                            }`}>
                              {(() => {
                                try {
                                  if (!bill.dueDate) return '';
                                  const datePart = bill.dueDate.split('T')[0];
                                  const parts = datePart.split('-');
                                  if (parts.length === 3) {
                                    return `${parts[2]}/${parts[1]}/${parts[0]}`;
                                  }
                                  return format(parseISO(bill.dueDate), 'dd/MM/yyyy');
                                } catch {
                                  return 'Data inválida';
                                }
                              })()}
                            </span>
                          </div>
                        </td>

                        {/* Descrição */}
                        <td className="px-6 py-4">
                          <div className="flex flex-col">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-sm font-bold truncate max-w-xs sm:max-w-md ${
                                bill.status === 'paid' ? 'text-gray-400 line-through' : 'text-gray-900'
                              }`}>
                                {bill.description}
                              </span>
                              {bill.isInstallment && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-purple-50 text-purple-700 border border-purple-200 shadow-xs">
                                  <Layers className="h-3 w-3" />
                                  {bill.installmentNumber && bill.totalInstallments
                                    ? `Parcela ${bill.installmentNumber}/${bill.totalInstallments}`
                                    : 'Parcelada'}
                                </span>
                              )}
                            </div>
                            {bill.notes && (
                              <span className="text-xs text-gray-400 mt-0.5 truncate max-w-xs sm:max-w-md">
                                {bill.notes}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Categoria */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          {bill.category && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-600 border border-gray-200">
                              <Tag className="h-3 w-3 mr-1 text-gray-400" />
                              {bill.category}
                            </span>
                          )}
                        </td>

                        {/* Valor */}
                        <td className="px-6 py-4 whitespace-nowrap text-right">
                          <span className={`text-sm font-black font-semibold ${
                            bill.status === 'paid' ? 'text-gray-400 font-medium' : 'text-gray-900'
                          }`}>
                            R$ {bill.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </td>

                        {/* Status Badge */}
                        <td className="px-6 py-4 whitespace-nowrap text-center">
                          <button
                            onClick={() => handleToggleStatus(bill)}
                            className="focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-red-500 rounded-lg group"
                            title="Clique para alternar status"
                          >
                            {bill.status === 'paid' ? (
                              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-green-50 text-emerald-700 border border-green-200 group-hover:bg-emerald-100 transition-colors">
                                <Check className="h-3 w-3 mr-1" /> Pago
                              </span>
                            ) : overdue ? (
                              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 group-hover:bg-rose-100 transition-colors">
                                <AlertTriangle className="h-3 w-3 mr-1 text-rose-500" /> Atrasado
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 group-hover:bg-amber-100 transition-colors">
                                <Clock className="h-3 w-3 mr-1" /> Pendente
                              </span>
                            )}
                          </button>
                        </td>

                        {/* Ações */}
                        <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                          <div className="flex items-center justify-end space-x-2">
                            {/* Fast Action Pay/Revert */}
                            <button
                              onClick={() => handleToggleStatus(bill)}
                              className={`p-1.5 rounded-lg border transition-colors ${
                                bill.status === 'paid' 
                                  ? 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200' 
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-600 hover:bg-emerald-100'
                              }`}
                              title={bill.status === 'paid' ? 'Marcar como Pendente' : 'Marcar como Pago'}
                            >
                              {bill.status === 'paid' ? (
                                <RotateCcw className="h-4 w-4" />
                              ) : (
                                <Check className="h-4 w-4" />
                              )}
                            </button>

                            {/* Edit */}
                            <button
                              onClick={() => handleEditClick(bill)}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors"
                              title="Editar"
                            >
                              <Edit className="h-4 w-4" />
                            </button>

                            {/* Delete */}
                            <button
                              onClick={() => setBillToDelete(bill)}
                              className="p-1.5 rounded-lg border border-transparent bg-transparent text-gray-400 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-100 transition-colors"
                              title="Excluir"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-hidden shadow-2xl border border-gray-150 flex flex-col"
            >
              <div className="p-5 border-b flex items-center justify-between bg-gray-50/70 shrink-0">
                <h2 className="text-lg font-black text-gray-800 flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-red-500" />
                  {editingBill ? 'Editar Conta a Pagar' : 'Nova Conta a Pagar'}
                </h2>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 rounded-lg bg-gray-150/40 text-gray-400 hover:text-gray-600 transition-all focus:outline-none"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="p-5 space-y-4 flex-1 overflow-y-auto">
                {/* Descrição */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Descrição / Favorecido *</label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Ex: Fornecedor de lenha, Conta de Energia"
                    className="w-full border-2 border-gray-200 rounded-xl p-3 focus:border-red-500 outline-none font-medium text-sm transition-all"
                  />
                </div>

                {/* Valor e Data de Vencimento (Grid) */}
                <div className="grid grid-cols-2 gap-3">
                  {/* Valor */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                      {formData.isInstallment 
                        ? (formData.valueCalculationMode === 'total' ? 'Valor Total (R$) *' : 'Valor Parcela (R$) *') 
                        : 'Valor (R$) *'}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-sm font-bold text-gray-400">R$</span>
                      <input
                        type="text"
                        required
                        value={formData.amount}
                        onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                        placeholder="0,00"
                        className="w-full border-2 border-gray-200 rounded-xl py-3 pl-8 pr-3 focus:border-red-500 outline-none font-bold text-sm transition-all"
                      />
                    </div>
                  </div>

                  {/* Vencimento */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                      {formData.isInstallment ? '1º Vencimento *' : 'Vencimento *'}
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.dueDate}
                      onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                      className="w-full border-2 border-gray-200 rounded-xl p-3 focus:border-red-500 outline-none font-bold text-sm text-gray-700 transition-all cursor-pointer"
                    />
                  </div>
                </div>

                {/* Bloco de Compra / Conta Parcelada */}
                {!editingBill && (
                  <div className="bg-purple-50/70 border-2 border-purple-200 rounded-2xl p-4 transition-all space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2.5">
                        <div className="p-2 bg-purple-100 rounded-xl text-purple-700">
                          <Layers className="h-5 w-5" />
                        </div>
                        <div>
                          <label htmlFor="isInstallmentToggle" className="text-sm font-black text-gray-800 cursor-pointer block">
                            Compra ou Conta Parcelada?
                          </label>
                          <span className="text-[11px] text-gray-500 block">
                            Divide ou multiplica em parcelas automáticas
                          </span>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          id="isInstallmentToggle"
                          type="checkbox"
                          checked={formData.isInstallment}
                          onChange={(e) => setFormData({ ...formData, isInstallment: e.target.checked })}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
                      </label>
                    </div>

                    {formData.isInstallment && (
                      <div className="pt-2 border-t border-purple-200/80 space-y-3">
                        {/* Modo de cálculo: Total da Compra vs Valor da Parcela */}
                        <div>
                          <label className="text-[10px] font-bold text-purple-900 uppercase tracking-wider block mb-1.5">
                            O valor digitado acima corresponde a:
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setFormData({ ...formData, valueCalculationMode: 'total' })}
                              className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-left flex flex-col justify-center ${
                                formData.valueCalculationMode === 'total'
                                  ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                                  : 'bg-white text-gray-700 border-purple-200 hover:bg-purple-100/50'
                              }`}
                            >
                              <span>Valor Total da Compra</span>
                              <span className={`text-[10px] font-normal ${formData.valueCalculationMode === 'total' ? 'text-purple-100' : 'text-gray-400'}`}>
                                Dividir entre as parcelas
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setFormData({ ...formData, valueCalculationMode: 'parcela' })}
                              className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-left flex flex-col justify-center ${
                                formData.valueCalculationMode === 'parcela'
                                  ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                                  : 'bg-white text-gray-700 border-purple-200 hover:bg-purple-100/50'
                              }`}
                            >
                              <span>Valor de Cada Parcela</span>
                              <span className={`text-[10px] font-normal ${formData.valueCalculationMode === 'parcela' ? 'text-purple-100' : 'text-gray-400'}`}>
                                Multiplicar pelo número de parcelas
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Parcelas e Intervalo */}
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-purple-900 uppercase tracking-wider block mb-1">
                              Número de Parcelas:
                            </label>
                            <select
                              value={formData.totalInstallments}
                              onChange={(e) => setFormData({ ...formData, totalInstallments: Math.max(2, parseInt(e.target.value) || 2) })}
                              className="w-full border-2 border-purple-200 rounded-xl p-2.5 bg-white font-bold text-xs text-purple-950 outline-none focus:border-purple-500 cursor-pointer"
                            >
                              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 18, 24, 36, 48].map((n) => (
                                <option key={n} value={n}>
                                  {n}x parcelas
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-purple-900 uppercase tracking-wider block mb-1">
                              Intervalo:
                            </label>
                            <select
                              value={formData.installmentInterval}
                              onChange={(e) => setFormData({ ...formData, installmentInterval: e.target.value as any })}
                              className="w-full border-2 border-purple-200 rounded-xl p-2.5 bg-white font-bold text-xs text-purple-950 outline-none focus:border-purple-500 cursor-pointer"
                            >
                              <option value="mensal">Mensal (a cada mês / 30 dias)</option>
                              <option value="quinzenal">Quinzenal (a cada 15 dias)</option>
                              <option value="semanal">Semanal (a cada 7 dias)</option>
                              <option value="dias">Personalizado (em dias)</option>
                            </select>
                          </div>
                        </div>

                        {formData.installmentInterval === 'dias' && (
                          <div>
                            <label className="text-[10px] font-bold text-purple-900 uppercase tracking-wider block mb-1">
                              Dias entre cada parcela:
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={365}
                              value={formData.customIntervalDays}
                              onChange={(e) => setFormData({ ...formData, customIntervalDays: Math.max(1, parseInt(e.target.value) || 30) })}
                              className="w-full border-2 border-purple-200 rounded-xl p-2.5 bg-white font-bold text-xs text-purple-950 outline-none focus:border-purple-500"
                            />
                          </div>
                        )}

                        {/* Pré-visualização das parcelas */}
                        {computedInstallments.length > 0 && (
                          <div className="bg-white rounded-xl p-3 border border-purple-200 space-y-2">
                            <div className="flex items-center justify-between text-xs font-black text-purple-950 pb-1 border-b border-purple-100">
                              <span className="flex items-center gap-1.5">
                                <CreditCard className="h-3.5 w-3.5 text-purple-600" />
                                Cronograma ({computedInstallments.length} parcelas)
                              </span>
                              <span>
                                Total: R$ {computedInstallments
                                  .reduce((acc, cur) => acc + cur.amount, 0)
                                  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                            <div className="max-h-36 overflow-y-auto space-y-1 pr-1 scrollbar-thin">
                              {computedInstallments.map((inst) => (
                                <div
                                  key={inst.number}
                                  className="flex items-center justify-between text-[11px] bg-purple-50/50 px-2.5 py-1.5 rounded-lg border border-purple-100"
                                >
                                  <span className="font-bold text-purple-900">
                                    {inst.number}ª Parcela ({inst.number}/{formData.totalInstallments})
                                  </span>
                                  <span className="text-gray-500">
                                    Vencimento: {inst.dueDate.split('-').reverse().join('/')}
                                  </span>
                                  <span className="font-black text-purple-950">
                                    R$ {inst.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Banner de aviso ao editar parcela individual */}
                {editingBill && editingBill.isInstallment && (
                  <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-purple-800">
                    <Layers className="h-4 w-4 text-purple-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-black">
                        Esta conta faz parte de uma compra parcelada ({editingBill.installmentNumber}/{editingBill.totalInstallments})
                      </p>
                      <p className="text-[11px] text-purple-600 mt-0.5">
                        A alteração deste registro atualizará apenas esta parcela específica, mantendo as demais salvas.
                      </p>
                    </div>
                  </div>
                )}

                {/* Categoria */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Categoria *</label>
                    <button
                      type="button"
                      onClick={() => setFormData({ 
                        ...formData, 
                        isCustomCategory: !formData.isCustomCategory,
                        category: !formData.isCustomCategory ? 'custom' : 'Matéria-prima'
                      })}
                      className="text-[10px] font-bold text-red-600 hover:text-red-700 underline focus:outline-none"
                    >
                      {formData.isCustomCategory ? 'Escolher existente' : 'Outra categoria'}
                    </button>
                  </div>

                  {formData.isCustomCategory ? (
                    <input
                      type="text"
                      required
                      maxLength={50}
                      value={formData.customCategory}
                      onChange={(e) => setFormData({ ...formData, customCategory: e.target.value })}
                      placeholder="Ex: Fornecedor de Carnes"
                      className="w-full border-2 border-gray-200 rounded-xl p-3 focus:border-red-500 outline-none font-medium text-sm transition-all"
                    />
                  ) : (
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full border-2 border-gray-200 rounded-xl p-3 focus:border-red-500 outline-none font-bold text-sm text-gray-600 transition-all cursor-pointer h-[48px]"
                    >
                      {DEFAULT_CATEGORIES.map((cat, i) => (
                        <option key={i} value={cat}>{cat}</option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Observações */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Observações (opcional)</label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Adicione observações ou detalhes extras sobre o boleto ou conta."
                    className="w-full border-2 border-gray-200 rounded-xl p-3 focus:border-red-500 outline-none font-medium text-sm transition-all resize-none"
                  />
                </div>

                {/* Buttons controls */}
                <div className="flex items-center space-x-3 pt-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-bold transition-all text-sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex-1 bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl font-bold transition-all text-sm shadow-md hover:shadow-lg"
                  >
                    {editingBill ? 'Salvar Alterações' : (formData.isInstallment ? `Lançar ${formData.totalInstallments}x Parcelas` : 'Salvar Conta')}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {billToDelete && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl border border-gray-150 p-6 text-center"
            >
              <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-red-100 text-red-600 mb-4 animate-bounce">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-black text-gray-800">
                {billToDelete.isInstallment ? 'Excluir Parcela / Compra?' : 'Excluir Conta a Pagar?'}
              </h3>
              <p className="text-sm text-gray-500 mt-2">
                Tem certeza de que deseja excluir a conta <span className="font-extrabold text-gray-800">"{billToDelete.description}"</span>?
              </p>
              {billToDelete.amount && (
                <p className="text-sm font-black text-red-600 mt-1">
                  Valor desta parcela: R$ {billToDelete.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
              )}

              {billToDelete.isInstallment && billToDelete.installmentGroupId ? (
                <div className="mt-4 space-y-2.5">
                  <p className="text-xs text-purple-800 bg-purple-50 py-2 px-3 rounded-lg border border-purple-200 font-bold">
                    Esta conta faz parte de um parcelamento ({billToDelete.installmentNumber}/{billToDelete.totalInstallments}). O que deseja fazer?
                  </p>

                  <button
                    type="button"
                    onClick={() => handleDeleteBill(billToDelete.id)}
                    className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 py-2.5 px-3 rounded-xl font-bold transition-all text-xs"
                  >
                    Excluir apenas esta parcela ({billToDelete.installmentNumber}/{billToDelete.totalInstallments})
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteAllInstallments(billToDelete.installmentGroupId!)}
                    className="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 px-3 rounded-xl font-bold transition-all text-xs shadow-md"
                  >
                    Excluir TODAS as parcelas desta compra
                  </button>

                  <button
                    type="button"
                    onClick={() => setBillToDelete(null)}
                    className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 py-2 rounded-xl font-bold transition-all text-xs mt-1"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-rose-500 mt-3 bg-rose-50 py-1.5 px-3 rounded-lg border border-rose-100 font-bold">
                    Esta ação é irreversível e excluirá o registro permanentemente.
                  </p>

                  <div className="flex items-center space-x-3 mt-6">
                    <button
                      type="button"
                      onClick={() => setBillToDelete(null)}
                      className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold transition-all text-xs"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBill(billToDelete.id)}
                      className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold transition-all text-xs shadow-md hover:shadow-lg"
                    >
                      Confirmar Exclusão
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
