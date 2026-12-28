import { useCallback, useRef, useState } from 'react';
import { fetchCategories } from '../api/categoryApi';
import type { Category } from '../types/category';

export const useCategories = () => {
  const [categories, setCategories] = useState<Category[]>([]);
  const generation = useRef(0);
  const replaceCategories = useCallback((next: Category[]) => {
    generation.current++;
    setCategories(next);
  }, []);
  const loadCategories = useCallback(async () => {
    const request = ++generation.current;
    try {
      const list = await fetchCategories();
      if (generation.current === request) setCategories(list);
    } catch (error) {
      console.error('카테고리 목록을 불러오지 못했습니다.', error);
    }
  }, []);

  return { categories, loadCategories, replaceCategories };
};
