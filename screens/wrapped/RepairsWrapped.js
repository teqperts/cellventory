import BrandedLayout from '../../components/BrandedLayout';
import RepairsScreen from '../RepairsScreen';

export default function RepairsWrapped(props) {
  return (
    <BrandedLayout>
      <RepairsScreen {...props} />
    </BrandedLayout>
  );
}
