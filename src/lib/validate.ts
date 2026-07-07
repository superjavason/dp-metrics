import { getDb } from './db';
import { isFilterGroup, type FilterNode } from './types';

// 过滤条件逻辑树校验
export function validateFilterTree(node: FilterNode): void {
  if (isFilterGroup(node)) {
    if (!['AND', 'OR'].includes(node.logic)) throw new Error('过滤树逻辑只能为 AND/OR');
    node.children.forEach(validateFilterTree);
    return;
  }
  const ops = ['=', '!=', 'in', 'not_in', '>', '<', '>=', '<=', 'is_null', 'is_not_null'];
  if (!ops.includes(node.operator)) throw new Error(`不支持的过滤操作符：${node.operator}`);
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(node.field)) throw new Error(`过滤字段非法：${node.field}`);
  if (!['is_null', 'is_not_null'].includes(node.operator) && (node.value === undefined || node.value === '')) {
    throw new Error(`过滤条件 ${node.field} ${node.operator} 缺少值`);
  }
  if (node.dimension_id) {
    const dim = getDb().prepare('SELECT id FROM dimensions WHERE id = ? AND deleted = 0').get(node.dimension_id);
    if (!dim) throw new Error(`过滤条件引用的维度不存在：${node.dimension_id}`);
  }
}
