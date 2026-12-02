import React, { useMemo, useState, useEffect } from 'react';
import { supabase } from '../supabaseClient';
import { TrendingUp, Clock, AlertCircle, Package, History, BarChart3, PieChart as PieIcon, Edit3, Send, PlusCircle, Calculator, Activity, Truck, FileSpreadsheet, Layers, Calendar } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import * as XLSX from 'xlsx';

// Components
import RateCalculator from './RateCalculator';

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#fb7185', '#2dd4bf', '#a855f7', '#ec4899'];

const isForLaminationQuality = (q) => (q || '').toLowerCase().includes('for lamination');
const isBoppQuality = (q) => {
  const s = (q || '').toLowerCase();
  return s.includes('bopp') || (s.includes('laminated') && !s.includes('for lamination'));
};

const DashboardView = React.memo(({ rolls, materials, isAdmin, fetchData }) => {
  const todayDate = useMemo(() => new Date(), []);
  
  // Shift "Today" backwards if it's currently before 8 AM
  const shiftedTodayDate = useMemo(() => {
    const d = new Date(todayDate);
    if (d.getHours() < 8) d.setDate(d.getDate() - 1);
    return d;
  }, [todayDate]);
  
  const todayStr = useMemo(() => shiftedTodayDate.toLocaleDateString(), [shiftedTodayDate]);
  
  // --- UNIFIED REPORTING STATE ---
  const [plantView, setPlantView] = useState('fabric'); // 'fabric' | 'lamination'
  const [consumptionLogs, setConsumptionLogs] = useState([]);
  const [showAllMaterials, setShowAllMaterials] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    return `${shiftedTodayDate.getFullYear()}-${String(shiftedTodayDate.getMonth() + 1).padStart(2, '0')}`;
  });
  
  useEffect(() => {
    const fetchLogs = async () => {
      const { data } = await supabase.from('consumption_logs').select('*');
      if (data) setConsumptionLogs(data);
    };
    fetchLogs();
  }, [rolls]);

  const availableMonths = useMemo(() => {
    const months = new Set();
    rolls.forEach(r => {
      if (r.created_at) {
        const d = new Date(r.created_at);
        if (d.getHours() < 8) d.setDate(d.getDate() - 1);
        months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
    });
    consumptionLogs.forEach(c => {
      if (c.date) months.add(c.date.substring(0, 7));
    });
    months.add(`${shiftedTodayDate.getFullYear()}-${String(shiftedTodayDate.getMonth() + 1).padStart(2, '0')}`);
    return Array.from(months).sort().reverse(); 
  }, [rolls, consumptionLogs, shiftedTodayDate]);

  // 1. MASTER DATA PROCESSOR (8AM-8AM Shift Aligned + Plant Separated)
  const processedData = useMemo(() => {
    const inStock = [];
    const producedToday = [];
    const dispatchedToday = [];
    const agedMap = {};
    let totalAgedWeight = 0;
    const dateMap = {};

    rolls.forEach(r => {
      const bopp = isBoppQuality(r.quality);
      const forLam = isForLaminationQuality(r.quality);

      // Filter rolls by active plant view
      if (plantView === 'fabric' && bopp) return;
      if (plantView === 'lamination' && !bopp) return;

      // 8 AM Shift Adjustments for Production
      const createdD = new Date(r.created_at || todayDate);
      if (createdD.getHours() < 8) createdD.setDate(createdD.getDate() - 1);
      const rDateStr = createdD.toLocaleDateString();
      const weight = parseFloat(r.net_weight) || 0;

      if (r.status === 'in_stock') {
        inStock.push(r);
        const diffDays = Math.ceil(Math.abs(shiftedTodayDate - createdD) / (1000 * 60 * 60 * 24));
        if (diffDays > 30) {
          agedMap[r.quality] = (agedMap[r.quality] || 0) + weight;
          totalAgedWeight += weight;
        }
      }

      if (rDateStr === todayStr) producedToday.push(r);

      // 8 AM Shift Adjustments for Dispatch (Exclude "For Lamination" internal transfers from Sales)
      if (r.status === 'dispatched' && r.dispatched_at && !forLam) {
        const dispD = new Date(r.dispatched_at);
        if (dispD.getHours() < 8) dispD.setDate(dispD.getDate() - 1);
        const dStr = dispD.toLocaleDateString();
        
        if (dStr === todayStr) dispatchedToday.push(r);

        if (!dateMap[dStr]) dateMap[dStr] = { p: 0, d: 0, pw: 0, dw: 0 };
        dateMap[dStr].d += 1;
        dateMap[dStr].dw += weight;
      }

      if (r.created_at) {
        if (!dateMap[rDateStr]) dateMap[rDateStr] = { p: 0, d: 0, pw: 0, dw: 0 };
        dateMap[rDateStr].p += 1;
        dateMap[rDateStr].pw += weight;
      }
    });

    return { inStock, producedToday, dispatchedToday, agedMap, totalAgedWeight, dateMap };
  }, [rolls, todayStr, shiftedTodayDate, todayDate, plantView]);

  // 2. TIMELINE CALCULATIONS (Monthly Activity Graph - Shift Aligned)
  const { timelineData, totalProdMonth, totalDispMonth } = useMemo(() => {
    const data = [];
    let pSum = 0; let dSum = 0;
    
    const [year, month] = selectedMonth.split('-');
    const start = new Date(year, parseInt(month) - 1, 1);
    
    const isCurrentMonth = year == shiftedTodayDate.getFullYear() && parseInt(month) === shiftedTodayDate.getMonth() + 1;
    const end = isCurrentMonth ? shiftedTodayDate : new Date(year, parseInt(month), 0);
    
    const tempDate = new Date(start);
    while (tempDate <= end) {
      const s = tempDate.toLocaleDateString();
      const day = processedData.dateMap[s] || { p: 0, d: 0, pw: 0, dw: 0 };
      pSum += day.pw; dSum += day.dw;
      
      data.push({ date: tempDate.getDate().toString(), Produced: day.p, Dispatched: day.d });
      tempDate.setDate(tempDate.getDate() + 1);
    }
    return { timelineData: data, totalProdMonth: (pSum / 1000).toFixed(2), totalDispMonth: (dSum / 1000).toFixed(2) };
  }, [processedData.dateMap, shiftedTodayDate, selectedMonth]);

  // 3. DYNAMIC CONSUMPTION CHART PREP (Plant Separated)
  const { consumptionChartData, uniqueMaterials, cumulativeTotals } = useMemo(() => {
    const dailyMap = {};
    const materialsSet = new Set();
    const totals = {};

    const getShiftDateString = (dateString) => {
      const d = new Date(dateString);
      if (d.getHours() < 8) d.setDate(d.getDate() - 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    consumptionLogs.forEach(log => {
      if (!log.date.startsWith(selectedMonth)) return;
      const isLamLog = log.plant === 'lamination';
      if (plantView === 'fabric' && isLamLog) return;
      if (plantView === 'lamination' && !isLamLog) return;

      if (!dailyMap[log.date]) {
        const dayString = parseInt(log.date.split('-')[2], 10).toString();
        dailyMap[log.date] = { date: log.date, displayDate: dayString };
      }
      
      if (log.consumed_data && typeof log.consumed_data === 'object') {
        Object.entries(log.consumed_data).forEach(([matName, kgVal]) => {
          if (matName.toLowerCase().includes('core pipe')) return;
          
          materialsSet.add(matName);
          const kg = parseFloat(kgVal) || 0;
          
          dailyMap[log.date][matName] = (dailyMap[log.date][matName] || 0) + kg;
          totals[matName] = (totals[matName] || 0) + kg;
        });
      }
    });

    // In Lamination view, also include dispatched "For Lamination" rolls as Base Fabric input
    if (plantView === 'lamination') {
      const baseFabricLabel = 'Base Fabric (For Lamination)';
      rolls.forEach(r => {
        if (isForLaminationQuality(r.quality) && r.status === 'dispatched' && r.dispatched_at) {
          const shiftDate = getShiftDateString(r.dispatched_at);
          if (!shiftDate.startsWith(selectedMonth)) return;

          if (!dailyMap[shiftDate]) {
            const dayString = parseInt(shiftDate.split('-')[2], 10).toString();
            dailyMap[shiftDate] = { date: shiftDate, displayDate: dayString };
          }
          const kg = parseFloat(r.net_weight) || 0;
          materialsSet.add(baseFabricLabel);
          dailyMap[shiftDate][baseFabricLabel] = (dailyMap[shiftDate][baseFabricLabel] || 0) + kg;
          totals[baseFabricLabel] = (totals[baseFabricLabel] || 0) + kg;
        }
      });
    }

    const getSortValue = (name) => {
      const lower = name.toLowerCase();
      if (lower.includes('base fabric')) return 5;
      if (lower.includes('pp') && !lower.includes('rpp') && !lower.includes('recycled')) return 10;
      if (lower.includes('rpp') || lower.includes('recycled')) return 20;
      const mat = materials.find(m => m.name === name);
      const cat = mat ? mat.category : 'Others';
      if (cat === 'Filler') return 30;
      if (cat === 'Colour') return 40;
      if (cat === 'Additives') return 50;
      return 60;
    };

    const sortedMaterials = Array.from(materialsSet).sort((a, b) => getSortValue(a) - getSortValue(b));
    const sortedData = Object.values(dailyMap).sort((a,b) => a.date.localeCompare(b.date));

    return {
      consumptionChartData: sortedData,
      uniqueMaterials: sortedMaterials,
      cumulativeTotals: totals
    };
  }, [consumptionLogs, materials, rolls, selectedMonth, plantView]);

  const materialLegendItems = useMemo(() => {
    return uniqueMaterials
      .map((matName, index) => ({
        name: matName,
        total: cumulativeTotals[matName] || 0,
        color: CHART_COLORS[index % CHART_COLORS.length],
      }))
      .sort((a, b) => b.total - a.total);
  }, [uniqueMaterials, cumulativeTotals]);

  // --- 4. SHIFT-ALIGNED EFFICIENCY CALCULATOR (Plant Separated) ---
  const { efficiencyChartData, efficiencyTotals } = useMemo(() => {
    const dailyStats = {};

    const getShiftDateString = (dateString) => {
      const d = new Date(dateString);
      if (d.getHours() < 8) d.setDate(d.getDate() - 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    consumptionLogs.forEach(log => {
      if (!log.date.startsWith(selectedMonth)) return;
      const isLamLog = log.plant === 'lamination';
      if (plantView === 'fabric' && isLamLog) return;
      if (plantView === 'lamination' && !isLamLog) return;

      if (!dailyStats[log.date]) {
        dailyStats[log.date] = { date: log.date, displayDate: parseInt(log.date.split('-')[2], 10).toString(), Consumption: 0, Production: 0, Wastage: 0 };
      }
      if (log.consumed_data && typeof log.consumed_data === 'object') {
        Object.entries(log.consumed_data).forEach(([matName, kgVal]) => {
          if (!matName.toLowerCase().includes('core pipe')) {
            dailyStats[log.date].Consumption += (parseFloat(kgVal) || 0);
          }
        });
      }
    });

    rolls.forEach(r => {
      const bopp = isBoppQuality(r.quality);
      const forLam = isForLaminationQuality(r.quality);

      // Lamination consumption also includes dispatched "For Lamination" base rolls
      if (plantView === 'lamination' && forLam && r.status === 'dispatched' && r.dispatched_at) {
        const dispShiftDate = getShiftDateString(r.dispatched_at);
        if (dispShiftDate.startsWith(selectedMonth)) {
          if (!dailyStats[dispShiftDate]) {
            dailyStats[dispShiftDate] = { date: dispShiftDate, displayDate: parseInt(dispShiftDate.split('-')[2], 10).toString(), Consumption: 0, Production: 0, Wastage: 0 };
          }
          dailyStats[dispShiftDate].Consumption += (parseFloat(r.net_weight) || 0);
        }
      }

      // Production filtered by active plant
      if (plantView === 'fabric' && bopp) return;
      if (plantView === 'lamination' && !bopp) return;

      if (r.created_at) {
        const shiftDate = getShiftDateString(r.created_at);
        if (!shiftDate.startsWith(selectedMonth)) return; 

        if (!dailyStats[shiftDate]) {
          dailyStats[shiftDate] = { date: shiftDate, displayDate: parseInt(shiftDate.split('-')[2], 10).toString(), Consumption: 0, Production: 0, Wastage: 0 };
        }
        dailyStats[shiftDate].Production += (parseFloat(r.net_weight) || 0);
      }
    });

    const sorted = Object.values(dailyStats).map(stat => {
      let w = 0;
      if (stat.Consumption > 0) {
         w = stat.Consumption - stat.Production;
      }
      return {
        ...stat,
        Consumption: parseFloat(stat.Consumption.toFixed(1)),
        Production: parseFloat(stat.Production.toFixed(1)),
        Wastage: parseFloat(w.toFixed(1))
      };
    }).sort((a,b) => a.date.localeCompare(b.date));

    const totals = sorted.reduce(
      (acc, cur) => ({
        Consumption: acc.Consumption + cur.Consumption,
        Production: acc.Production + cur.Production,
        Wastage: acc.Wastage + cur.Wastage,
      }),
      { Consumption: 0, Production: 0, Wastage: 0 }
    );

    return { efficiencyChartData: sorted, efficiencyTotals: totals };

  }, [consumptionLogs, rolls, selectedMonth, plantView]);

  // 5. FACTORY REPORT EXPORT LOGIC
  const downloadFactoryReport = () => {
    const wb = XLSX.utils.book_new();

    const filteredLogs = consumptionLogs.filter(log => {
      if (!log.date.startsWith(selectedMonth)) return false;
      const isLamLog = log.plant === 'lamination';
      return plantView === 'lamination' ? isLamLog : !isLamLog;
    });

    const consumptionSheet = filteredLogs.map(c => {
      const row = { "Date": c.date, "Shift": c.shift };
      if (c.consumed_data && typeof c.consumed_data === 'object') {
        Object.entries(c.consumed_data).forEach(([matName, kgVal]) => {
          row[`${matName} (kg)`] = kgVal;
        });
      }
      return row;
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(consumptionSheet), `Consumption_${selectedMonth}`);

    const statsSheet = [];
    const [year, month] = selectedMonth.split('-');
    const start = new Date(year, parseInt(month) - 1, 1);
    const end = new Date(year, parseInt(month), 0);
    const tempDate = new Date(start);
    
    while (tempDate <= end) {
      const s = tempDate.toLocaleDateString();
      const data = processedData.dateMap[s];
      if (data && (data.p > 0 || data.d > 0)) {
        statsSheet.push({
          "Date": s,
          "Total Produced Rolls": data.p,
          "Produced Weight (kg)": data.pw,
          "Total KSF Sales / Dispatched Rolls": data.d,
          "Dispatched Weight (kg)": data.dw
        });
      }
      tempDate.setDate(tempDate.getDate() + 1);
    }
    
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(statsSheet), `Sales_${selectedMonth}`);
    const prefix = plantView === 'lamination' ? 'KSF_Lamination_Report' : 'KSF_Factory_Report';
    XLSX.writeFile(wb, `${prefix}_${selectedMonth}.xlsx`);
  };

  // RECENT ACTIVITY
  const recentActivity = useMemo(() => {
    const events = [];
    rolls.forEach(r => {
      const bopp = isBoppQuality(r.quality);
      const forLam = isForLaminationQuality(r.quality);

      if (plantView === 'fabric' && bopp) return;
      if (plantView === 'lamination' && !bopp) return;

      if (r.created_at) {
        events.push({ id: `${r.product_id}-p`, productId: r.product_id, type: 'Produced', icon: <PlusCircle size={14} className="text-green-500" />, time: new Date(r.created_at), terminal: r.device_name || 'Production', weight: r.net_weight });
      }
      if (r.status === 'dispatched' && r.dispatched_at) {
        events.push({ id: `${r.product_id}-d`, productId: r.product_id, type: forLam ? 'To Lamination' : 'Sale', icon: <Send size={14} className="text-blue-500" />, time: new Date(r.dispatched_at), terminal: r.dispatched_by || 'KSF Logistics', weight: r.net_weight });
      }
    });
    return events.sort((a, b) => b.time - a.time).slice(0, 10);
  }, [rolls, plantView]);

  const qualityData = useMemo(() => {
    const c = {}; processedData.inStock.forEach(r => c[r.quality] = (c[r.quality] || 0) + (parseFloat(r.net_weight) || 0));
    return Object.entries(c).map(([name, w]) => ({ name: `${name} (${(w/1000).toFixed(2)}T)`, value: w }));
  }, [processedData.inStock]);

  const weightKg = processedData.inStock.reduce((s, r) => s + (parseFloat(r.net_weight) || 0), 0);

  return (
    <div className="space-y-4 pb-20 animate-in fade-in duration-500">

      {/* --- PLANT VIEW TOGGLE --- */}
      <div className="flex bg-gray-100 p-1.5 rounded-2xl gap-1 shadow-inner">
        <button
          onClick={() => setPlantView('fabric')}
          className={`flex-1 py-2.5 flex items-center justify-center gap-2 text-[11px] font-black uppercase tracking-widest rounded-xl transition-all ${plantView === 'fabric' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}
        >
          <Layers size={14} /> Fabric Plant
        </button>
        <button
          onClick={() => setPlantView('lamination')}
          className={`flex-1 py-2.5 flex items-center justify-center gap-2 text-[11px] font-black uppercase tracking-widest rounded-xl transition-all ${plantView === 'lamination' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}
        >
          <Package size={14} /> Lamination Plant
        </button>
      </div>
      
      {/* 1. STAT CARDS */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white p-4 rounded-2xl shadow-sm border-l-4 border-green-500 border border-gray-100">
          <div className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Today Production</div>
          <div className="text-2xl font-black text-gray-900">{processedData.producedToday.length} <span className="text-xs opacity-30">Rolls</span></div>
        </div>
        <div className="bg-white p-4 rounded-2xl shadow-sm border-l-4 border-blue-500 border border-gray-100">
          <div className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Today KSF Sales</div>
          <div className="text-2xl font-black text-gray-900">{processedData.dispatchedToday.length} <span className="text-xs opacity-30">Rolls</span></div>
        </div>
      </div>

      {/* 2. STOCK TOTALS */}
      <div className="bg-slate-900 text-white rounded-[2rem] p-6 shadow-2xl flex justify-around items-center border border-white/10">
        <div className="text-center">
          <div className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">In Stock</div>
          <div className="text-3xl font-black">{processedData.inStock.length}</div>
        </div>
        <div className="h-10 w-px bg-white/20" />
        <div className="text-center">
          <div className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">Weight Stock</div>
          <div className="text-3xl font-black text-green-400">{(weightKg/1000).toFixed(2)} <span className="text-xs font-normal text-white/50">Ton</span></div>
        </div>
      </div>

      {/* --- MASTER REPORTING CONTROLS --- */}
      <div className="bg-white p-3 rounded-2xl shadow-sm border border-gray-100 flex justify-between items-center z-10 sticky top-2">
        <div className="flex items-center gap-2">
          <Calendar size={18} className="text-indigo-600" />
          <select 
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="bg-gray-50 border border-gray-100 rounded-xl px-3 py-1.5 text-xs font-black text-gray-800 outline-none focus:ring-2 focus:ring-indigo-100 cursor-pointer"
          >
            {availableMonths.map(m => (
              <option key={m} value={m}>
                {new Date(m + '-01').toLocaleString('default', { month: 'short', year: 'numeric' })}
              </option>
            ))}
          </select>
        </div>
        <button onClick={downloadFactoryReport} className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all active:scale-95 shadow-md shadow-indigo-100">
          <FileSpreadsheet size={14} /> Export Month
        </button>
      </div>

      {/* --- FACTORY REPORT COMPONENT (DYNAMIC BARS) --- */}
      <div className="bg-white p-5 rounded-3xl shadow-sm border border-gray-100">
        <div className="flex justify-between items-center mb-4 border-b border-gray-50 pb-3">
          <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest flex items-center gap-2">
            <Layers size={16} className="text-indigo-600"/> Daily Material Consumption (Kg)
          </h3>
        </div>
        <div className="h-64 min-h-[256px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={consumptionChartData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="displayDate" fontSize={9} tick={{fontWeight: 'bold'}} axisLine={false} tickLine={false} />
              <YAxis fontSize={9} axisLine={false} tickLine={false} />
              <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)'}} />
              
              {uniqueMaterials.map((matName, index) => (
                <Bar 
                  key={matName} 
                  dataKey={matName} 
                  name={matName} 
                  stackId="a" 
                  fill={CHART_COLORS[index % CHART_COLORS.length]} 
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        {materialLegendItems.length > 0 && (
          <div className="mt-3 pt-3 border-t border-gray-50">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {(showAllMaterials ? materialLegendItems : materialLegendItems.slice(0, 6)).map((item) => (
                <div key={item.name} className="flex items-center justify-between gap-2 bg-gray-50 px-2.5 py-1.5 rounded-lg border border-gray-100">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="text-[10px] font-bold text-gray-700 truncate">{item.name}</span>
                  </div>
                  <span className="text-[10px] font-black text-gray-900 shrink-0">
                    {Number(item.total.toFixed(1)).toLocaleString()} kg
                  </span>
                </div>
              ))}
            </div>
            {materialLegendItems.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllMaterials(prev => !prev)}
                className="mt-2.5 w-full py-1.5 text-[10px] font-black uppercase tracking-widest text-indigo-600 bg-indigo-50/70 hover:bg-indigo-100/70 rounded-xl transition-colors"
              >
                {showAllMaterials ? 'Show less' : `Show all (${materialLegendItems.length})`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* --- FACTORY EFFICIENCY COMPONENT (STACKED) --- */}
      <div className="bg-white p-5 rounded-3xl shadow-sm border border-gray-100">
        <div className="flex justify-between items-center mb-4 border-b border-gray-50 pb-3">
          <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest flex items-center gap-2">
            <Activity size={16} className="text-blue-600"/> Daily Efficiency: C / P / W (Kg)
          </h3>
        </div>
        <div className="h-64 min-h-[256px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={efficiencyChartData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="displayDate" fontSize={9} tick={{fontWeight: 'bold'}} axisLine={false} tickLine={false} />
              <YAxis fontSize={9} axisLine={false} tickLine={false} />
              <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)'}} />
              <Legend 
                verticalAlign="top" 
                align="right" 
                wrapperStyle={{ fontSize: '10px', fontWeight: 'bold', paddingBottom: '10px' }} 
                formatter={(val) => `${val} (${Number((efficiencyTotals[val] || 0).toFixed(1)).toLocaleString()} kg)`}
              />
              
              <Bar dataKey="Consumption" stackId="a" fill="#3b82f6" />
              <Bar dataKey="Production" stackId="a" fill="#22c55e" />
              <Bar dataKey="Wastage" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 3. PERFORMANCE CHART */}
      <div className="bg-white p-5 rounded-3xl shadow-sm border border-gray-100">
        <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest flex items-center gap-2 mb-4">
          <BarChart3 size={16} className="text-blue-600"/> Monthly Activity
        </h3>
        <div className="h-56 min-h-[224px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={timelineData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="date" fontSize={9} tick={{fontWeight: 'bold'}} axisLine={false} tickLine={false} />
              <YAxis fontSize={9} axisLine={false} tickLine={false} />
              <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)'}} />
              
              <Legend 
                verticalAlign="top" 
                align="right" 
                wrapperStyle={{ fontSize: '10px', fontWeight: 'bold', paddingBottom: '10px' }} 
                formatter={(val) => val === 'Produced' ? `P (${totalProdMonth}T)` : `Sales (${totalDispMonth}T)`} 
              />

              <Bar dataKey="Produced" fill="#22c55e" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Dispatched" name="Sales" fill="#3b82f6" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 4. RECENT ACTIVITY */}
      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 bg-gray-50/50 border-b flex items-center justify-between">
          <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest flex items-center gap-2">
            <Clock size={16}/> Recent Actions
          </h3>
          <button onClick={fetchData} className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-400">
            <Activity size={14} />
          </button>
        </div>
        <div className="divide-y divide-gray-50">
          {recentActivity.map((r) => (
            <div key={r.id} className="p-4 flex justify-between items-center hover:bg-gray-50 transition-colors">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-gray-50 rounded-xl">{r.icon}</div>
                <div>
                  <div className="font-black text-sm text-gray-900 tracking-tight">{r.productId}</div>
                  <div className="text-[10px] font-bold text-gray-400 uppercase tracking-tight">
                    {r.type} <span className="text-blue-500/60 mx-1">•</span> {r.terminal}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="font-black text-gray-900 text-sm">{r.weight} kg</div>
                <div className="text-[10px] font-bold text-blue-500">{r.time.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 5. QUALITY MIX BREAKDOWN */}
      <div className="bg-white p-5 rounded-3xl shadow-sm border border-gray-100">
        <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest flex items-center gap-2 mb-4">
          <PieIcon size={16} className="text-blue-600"/> Quality Mix
        </h3>
        <div className="h-64 min-h-[256px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={qualityData} cx="50%" cy="50%" innerRadius={60} outerRadius={85} paddingAngle={5} dataKey="value">
                {qualityData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="none" />)}
              </Pie>
              <Tooltip />
              <Legend layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '10px', fontWeight: 'bold', paddingTop: '10px' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 6. AGED STOCK */}
      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 bg-red-50/50 border-b flex items-center gap-2">
          <History size={16} className="text-red-500" />
          <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest">
            Aged Stock ({">"}30 Days) - {(processedData.totalAgedWeight/1000).toFixed(2)}T
          </h3>
        </div>
        <div className="p-4 grid grid-cols-2 gap-2">
          {Object.entries(processedData.agedMap).map(([q, w], i) => (
            <div key={i} className="bg-gray-50 p-3 rounded-2xl flex justify-between items-center border border-gray-100">
              <span className="text-[10px] font-black text-gray-400 uppercase">{q}</span>
              <span className="text-sm font-black text-red-600">{w.toFixed(1)} <span className="text-[10px] opacity-40">kg</span></span>
            </div>
          ))}
        </div>
      </div>

      {/* 7. SHORTAGE ALERTS */}
      {materials.filter(m => m.stock_quantity < m.min_level).length > 0 && (
        <div className="bg-white p-5 rounded-3xl border-l-8 border-red-500 shadow-sm border border-gray-100">
          <h3 className="font-black text-red-800 flex items-center gap-2 mb-3 text-sm uppercase tracking-widest">
            <AlertCircle size={16}/> Stock Warning
          </h3>
          <div className="space-y-2">
            {materials.filter(m => m.stock_quantity < m.min_level).map(m => (
              <div key={m.id} className="flex justify-between items-center bg-red-50 p-3 rounded-2xl border border-red-100">
                <div className="font-black text-sm text-gray-800">{m.name}</div>
                <div className="text-sm font-black text-red-700">{m.stock_quantity} kg</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --- RATE CALCULATOR --- */}
      <div className="pt-6 border-t-2 border-slate-100 space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <Calculator size={18} className="text-blue-600" />
          <h3 className="text-sm font-black text-gray-800 uppercase tracking-widest">Fabric Rate Calculator</h3>
        </div>
        <RateCalculator isAdmin={isAdmin} fetchData={fetchData} />
      </div>

    </div>
  );
});

export default DashboardView;