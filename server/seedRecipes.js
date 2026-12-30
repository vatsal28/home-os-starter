'use strict';
// A few everyday recipes, written for this app, so Meals isn't empty on the first day.
// Change or delete them in the app. Editing this file later doesn't change a home that exists.
module.exports = [
  { title: 'Red Lentil Dal', cuisine: 'Indian', mealType: 'dinner,lunch', totalTimeMinutes: 35, servings: '4', vegetarian: true, summary: 'Soft lentils with warm spices. Good with rice or bread.',
    ingredients: ['250 g red lentils', '1 onion, chopped', '3 cloves garlic, sliced', '1 tsp cumin seeds', '1 tsp turmeric', '2 tomatoes, chopped', '2 tbsp oil', 'Salt', '1 handful fresh coriander'],
    steps: ['Rinse the lentils. Simmer them with the turmeric in 900 ml water for 20 minutes, until soft.', 'Heat the oil and let the cumin seeds sizzle for 30 seconds.', 'Add the onion and fry until golden, then add the garlic for one minute.', 'Add the tomatoes and cook until they fall apart.', 'Stir this into the lentils, add salt, and finish with coriander.'] },
  { title: 'Chickpea and Spinach Curry', cuisine: 'Indian', mealType: 'dinner', totalTimeMinutes: 30, servings: '4', vegetarian: true, summary: 'One pan, mostly from the cupboard.',
    ingredients: ['2 cans chickpeas, drained', '200 g spinach', '1 onion, chopped', '2 cloves garlic, crushed', '1 tbsp ginger, grated', '1 can chopped tomatoes', '2 tsp garam masala', '100 ml coconut milk', '2 tbsp oil', 'Salt'],
    steps: ['Fry the onion in the oil for 8 minutes.', 'Add the garlic, ginger and garam masala and stir for one minute.', 'Add the tomatoes and chickpeas and simmer for 12 minutes.', 'Stir in the spinach and coconut milk until the spinach wilts. Add salt.'] },
  { title: 'Tomato Basil Pasta', cuisine: 'Italian', mealType: 'dinner,lunch', totalTimeMinutes: 20, servings: '2', vegetarian: true, summary: 'Ready in the time the pasta takes.',
    ingredients: ['200 g pasta', '300 g cherry tomatoes, halved', '2 cloves garlic, sliced', '3 tbsp olive oil', '1 handful basil', '40 g parmesan, grated', 'Salt and pepper'],
    steps: ['Boil the pasta in salted water. Keep a cup of the water.', 'Warm the garlic in the oil for a minute, then add the tomatoes and cook until they burst.', 'Toss in the pasta with a splash of its water.', 'Take off the heat and stir in the basil and parmesan.'] },
  { title: 'Vegetable Fried Rice', cuisine: 'Chinese', mealType: 'lunch,dinner', totalTimeMinutes: 20, servings: '2', vegetarian: true, summary: 'The best use for yesterday\'s rice.',
    ingredients: ['400 g cooked rice, cold', '2 eggs, beaten', '1 carrot, diced', '100 g peas', '3 spring onions, sliced', '2 cloves garlic, chopped', '2 tbsp soy sauce', '2 tbsp oil'],
    steps: ['Scramble the eggs in half the oil and set them aside.', 'Fry the carrot, peas and garlic in the rest of the oil for 4 minutes.', 'Add the rice and press it into the hot pan so that it catches a little.', 'Add the soy sauce, eggs and spring onions and toss for one minute.'] },
  { title: 'Banana Oat Pancakes', cuisine: '', mealType: 'breakfast', totalTimeMinutes: 15, servings: 'makes 8 pancakes', vegetarian: true, summary: 'Three things in a blender.',
    ingredients: ['2 bananas', '2 eggs', '100 g oats', '1 tsp baking powder', '1 tbsp butter', 'Honey, to serve'],
    steps: ['Blend the bananas, eggs, oats and baking powder. Leave for 5 minutes.', 'Melt a little butter in a pan over a medium heat.', 'Cook small pancakes for 2 minutes on each side.', 'Serve warm with honey.'] },
  { title: 'Lemon Garlic Chicken', cuisine: '', mealType: 'dinner', totalTimeMinutes: 40, servings: '4', vegetarian: false, summary: 'A tray in the oven and little to wash.',
    ingredients: ['8 chicken thighs', '600 g potatoes, in small pieces', '1 lemon', '5 cloves garlic', '3 tbsp olive oil', '1 tsp dried oregano', 'Salt and pepper'],
    steps: ['Heat the oven to 210 C.', 'Toss the potatoes with half the oil on a large tray and roast for 10 minutes.', 'Rub the chicken with lemon zest, crushed garlic, oregano, salt and the rest of the oil.', 'Put the chicken on the potatoes and roast for 25 minutes, until the juices run clear.', 'Squeeze the lemon over the tray.'] },
  { title: 'Chicken Noodle Soup', cuisine: '', mealType: 'dinner,lunch', totalTimeMinutes: 35, servings: '4', vegetarian: false, summary: 'For a cold day, or a cold.',
    ingredients: ['400 g chicken breast', '1.5 l chicken stock', '150 g egg noodles', '2 carrots, sliced', '2 celery sticks, sliced', '1 onion, chopped', '1 tbsp oil', '1 handful parsley', 'Salt and pepper'],
    steps: ['Soften the onion, carrots and celery in the oil for 6 minutes.', 'Add the stock and the whole chicken breasts and simmer for 15 minutes.', 'Take out the chicken and shred it with two forks.', 'Cook the noodles in the soup, then put the chicken back.', 'Add the parsley, salt and pepper.'] },
  { title: 'Smoky Chicken and Bean Bowl', cuisine: 'Mexican', mealType: 'dinner,lunch', totalTimeMinutes: 30, servings: '2', vegetarian: false, summary: 'Everyone builds their own.',
    ingredients: ['300 g chicken breast, in strips', '150 g rice', '1 can black beans, drained', '1 red bell pepper, sliced', '1 avocado, sliced', '100 g sweetcorn', '1 lime', '1 tsp ground cumin', '1 tsp smoked paprika', '1 tbsp oil'],
    steps: ['Cook the rice.', 'Toss the chicken with cumin, paprika and salt, and fry it in the oil for 6 minutes.', 'Add the pepper and cook for 3 minutes more.', 'Warm the beans and sweetcorn.', 'Fill the bowls with rice, beans, chicken and avocado, and squeeze lime over the top.'] },
];
